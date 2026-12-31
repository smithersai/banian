import assert from "node:assert/strict"
import { test } from "node:test"
import { textVersion } from "./browser.mjs"

async function checkBytes(blob, expected) {
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()), Buffer.from(expected))
}

test("a one-letter edit preserves each UTF-8 format and undo restores the input", async () => {
  for (const bom of ["", "\uFEFF"]) {
    for (const ending of ["\n", "\r\n", "\r"]) {
      const input = bom + "Nte" + ending + "e\u0301🌱" + ending
      const file = textVersion(Buffer.from(input))
      assert.equal(file.text, "Nte\ne\u0301🌱\n")
      await checkBytes(file.edit("Note\ne\u0301🌱\n"), input.replace("Nte", "Note"))
      await checkBytes(file.edit(file.text), input)
      await checkBytes(file.edit("new\nline"), bom + "new" + ending + "line")
    }
  }
})

test("new lines inherit the first separator while unchanged mixed lines keep theirs", async () => {
  const input = "one\r\ntwo\nthree\rfour"
  const file = textVersion(Buffer.from(input))
  await checkBytes(file.edit("one\ntwo!\nnew\nthree\nfour"), "one\r\ntwo!\r\nnew\nthree\rfour")
  await checkBytes(file.edit("one\ntwo!\nthree\nfour"), "one\r\ntwo!\nthree\rfour")
  await checkBytes(file.edit("one\ntwo!three\nfour"), "one\r\ntwo!three\rfour")
  await checkBytes(file.edit(file.text), input)
})

test("deleting the text between a CR and an LF leaves two line breaks", async () => {
  const file = textVersion(Buffer.from("a\rb\nc"))
  const edited = file.edit("a\n\nc")
  assert.equal(textVersion(await edited.arrayBuffer()).text, "a\n\nc")
})

test("the caret disambiguates edits on either side of the same mixed line break", async () => {
  const input = "\uFEFFone\r\ntwo\nthree\r\nfour"
  const create = () => textVersion(Buffer.from(input))
  // Inserting a line on either side of the LF gives identical textarea
  // values. Only the inserted separator inherits CRLF.
  const inserted = "one\ntwo\nnew\nthree\nfour"
  await checkBytes(create().edit(inserted, 12), "\uFEFFone\r\ntwo\nnew\r\nthree\r\nfour")
  await checkBytes(create().edit(inserted, 11), "\uFEFFone\r\ntwo\r\nnew\nthree\r\nfour")
  const deleted = "one\ntwo\nfour"
  await checkBytes(create().edit(deleted, 8), "\uFEFFone\r\ntwo\nfour")
  await checkBytes(create().edit(deleted, 7), "\uFEFFone\r\ntwo\r\nfour")
})

test("whole-line insert, typing and deletion preserve every adjacent separator combination", async () => {
  const separators = ["\n", "\r\n", "\r"]
  const before = "🌱\ntwo\n"
  const after = "three\nfour"
  for (const bom of ["", "\uFEFF"]) {
    for (const first of separators) for (const second of separators) for (const third of separators) {
      const prefix = bom + "🌱" + first + "two" + second
      const suffix = "three" + third + "four"
      const input = Buffer.from(prefix + suffix)
      for (const action of ["insert", "type", "delete"]) {
        const file = textVersion(input)
        const remove = action === "delete"
        const left = before + (remove ? "" : "new\n")
        if (action === "type") file.edit(before + "new" + after, before.length + 3)
        const edited = file.edit(left + (remove ? "four" : after), left.length)
        await checkBytes(edited, prefix + (remove ? "four" : "new" + first + suffix))
        await checkBytes(file.edit(file.text, before.length), input)
      }
    }
  }
})

test("partial undo and redo restore the edited draft across all separator styles", async () => {
  const separators = ["\n", "\r\n", "\r"]
  for (const bom of ["", "\uFEFF"]) {
    for (const a of separators) for (const b of separators) for (const c of separators) {
      const original = bom + "Code" + a + "One" + b + "Two" + c + "Three"
      const draft = original.replace("Code", "Code!")
      const shorter = draft.replace("One" + b, "")
      const file = textVersion(Buffer.from(original))
      const before = "Code!\nOne\nTwo\nThree"
      const after = "Code!\nTwo\nThree"
      await checkBytes(file.edit(before, 5, "insertText"), draft)
      await checkBytes(file.edit(after, 6, "deleteContentBackward"), shorter)
      await checkBytes(file.edit(before, 10, "historyUndo"), draft)
      await checkBytes(file.edit(after, 6, "historyRedo"), shorter)
      await checkBytes(file.edit(before, 10, "historyUndo"), draft)
      await checkBytes(file.edit(file.text, 4, "historyUndo"), original)
      await checkBytes(file.edit(before, 5, "historyRedo"), draft)
      await checkBytes(file.edit(after, 6, "historyRedo"), shorter)
    }
  }
})

test("a fresh insertion at a deleted line uses the default ending, unlike undo", async () => {
  const before = "Code!\nOne\nTwo\nThree"
  const after = "Code!\nTwo\nThree"
  for (const type of [undefined, "insertFromPaste"]) {
    const file = textVersion(Buffer.from("Code\r\nOne\nTwo\rThree"))
    file.edit(before, 5)
    file.edit(after, 6)
    const ending = type ? "\r\n" : "\n"
    await checkBytes(file.edit(before, 10, type), "Code!\r\nOne" + ending + "Two\rThree")
  }
})

test("one history event can undo several line deletions, then diverge after redo", async () => {
  const file = textVersion(Buffer.from("A\r\nB\nC\rD"))
  file.edit("A!\nB\nC\nD", 2, "insertText")
  file.edit("A!\nC\nD", 3, "deleteContentForward")
  file.edit("A!\nD", 3, "deleteContentForward")
  await checkBytes(file.edit("A!\nB\nC\nD", 7, "historyUndo"), "A!\r\nB\nC\rD")
  await checkBytes(file.edit("A!\nD", 3, "historyRedo"), "A!\r\nD")
  await checkBytes(file.edit("A!\nC\nD", 5, "historyUndo"), "A!\r\nC\rD")
  await checkBytes(file.edit("A!\nnew\nC\nD", 7, "insertFromPaste"), "A!\r\nnew\r\nC\rD")
  await checkBytes(file.edit("A!\nC\nD", 3, "historyUndo"), "A!\r\nC\rD")
  await checkBytes(file.edit("A!\nnew\nC\nD", 7, "historyRedo"), "A!\r\nnew\r\nC\rD")
})

test("undoing a manual return to the original restores the prior separator choices", async () => {
  const original = "A\r\nB\nC\rD"
  const file = textVersion(Buffer.from(original))
  const draft = "A!\nB\nC\nD"
  file.edit(draft, 2, "insertText")
  file.edit("A!\nC\nD", 3, "deleteContentForward")
  await checkBytes(file.edit(draft, 5, "insertFromPaste"), "A!\r\nB\r\nC\rD")
  await checkBytes(file.edit(file.text, 1, "deleteContentBackward"), original)
  // A second manual revert preserves the original endings. Undo it first.
  const another = "A!\r\nB\nC\rD"
  await checkBytes(file.edit(draft, 2, "insertText"), another)
  await checkBytes(file.edit(file.text, 1, "deleteContentBackward"), original)
  await checkBytes(file.edit(draft, 2, "historyUndo"), another)
  await checkBytes(file.edit(file.text, 1, "historyUndo"), original)
  await checkBytes(file.edit(draft, 2, "historyUndo"), "A!\r\nB\r\nC\rD")
  await checkBytes(file.edit(file.text, 1, "historyRedo"), original)
})
