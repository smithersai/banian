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
