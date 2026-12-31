# Banian controls

[Try the gallery](https://banian.ai/components/) or build the site as described in [README.md](README.md) and open /components/ on that server. No sign-in, model, Git access, pairing or account is involved. Static assets are required on first load. All examples work in memory after load. The sample meter and file rows never read a real project. Reload to reset.

## Source and inventory

Use [primary.css](primary.css) for all primary buttons and [controls.css](controls.css) for the remaining controls. The build includes the same gold bevel and curved edges on the homepage, in the pairing dialog, and in the workspace and gallery. The primary style is available before the workspace loads, without a new request. Its pressed state reverses the shadow without moving the label. Use Newsreader italic for titles, Geist for actions and Geist Mono for paths. Use the named color, spacing, hit size, contour and motion tokens in the stylesheet. Keep text and hit boxes stationary. Restrict movement to the decoration and honor reduced motion.

| Surface | Components to exercise |
| --- | --- |
| Workspace entry | Primary folder action, Advanced disclosure, labeled public repository input, secondary submit, status |
| Branch toolbar | Secondary actions, branch selector, naming field, validation, submit and recovery. Local folders also show Download branch ZIP, its file scope and a status message. |
| Browser editor | Search, file rows, empty state, editable text and download availability |
| App bar | Navigation, tab storage summary and breakdown, connection state |
| Guided tour | Gold Connect agent actions, local setup, close action, captions and approval |
| Gallery examples | The shared controls plus choices, toggle switches, panels, tabs, menus, tooltip, dialog, progress, example data table and recovery |

The app bar, tour and connection flow retain their own layout and behavior. The standalone [gallery](components.mjs) exercises [the same DOM factories](controls.mjs) as the editor. Examples of future uses of primitives do not enable new product features.

## Workspace keyboard focus

Opening a project or creating a branch moves focus to **Select branch** so the current branch is announced. Closing the project returns focus to **Choose a folder**. Scroll the workspace below the app bar. Use `--grove-focus-inset` for controls against a scrolling edge, including file rows, the editor and **Download file**.

Press Enter or Space on a file to focus **File content** when it opens. Escape returns to the selected file, or to **Find a file** if the filter hides it. Tab from the editor reaches **Download file**. A pointer selection leaves the editor unfocused so a touch keyboard stays closed.

If reading fails, keyboard focus moves to **Try again** when available. A retry keeps focus there until the file opens. Moving to another control while waiting cancels the focus transfer. File search announces empty or limited results through a separate status region.

To check offline, load `/app/` and disconnect. Choose a disposable folder with one text file and fork a branch. Tab to the editor, then **Download file**. Shift+Tab back to the branch selector. Check that each focused control stays visible below the meter, including when the meter wraps. This requires no login and sends no file data.

Repeat with forced colors enabled. The workspace and gallery introduction use the system canvas in place of artwork. File icons use the system button text color. Turn forced colors off to restore the artwork.

## File and branch identity

**File content** and **Download file** share the visible path, branch and current save guidance as their accessible description. **Download branch ZIP** identifies the branch and the scope of the archive. Keep these control names stable as the selection changes.

Use `fileRow(path, onSelect, edited)` to show **Edited** beside paths changed in this tab. Update the current row with `setFileEdited(row, edited)`. A fork inherits its parent's edits. Restoring the imported text clears the mark in that branch. A download attempt leaves the mark in place because the browser cannot confirm a save.

To verify offline, load the workspace, disconnect and choose a disposable folder containing `guide/README.md` and `api/README.md`. Fork a branch and edit both files. Filter by folder, switch branches and revert one edit. Check each path, branch and mark visually and with a screen reader. The labels use in-tab state and require no account or network access.

## Usage

```js
import { button, disclosure, field, input, selector, validation } from "./controls.mjs"

const pick = button("Choose a folder", openPicker, "", { variant: "primary" })
const repo = input("Public GitHub repository", { placeholder: "owner/repository" })
const source = disclosure("Advanced", field("Public GitHub repository", repo))
const open = button("Open repo", null, "", { type: "submit" })
const branches = selector("Select branch", ["main"])
validation(repo, "Enter the repository owner and name.", errorRegion)
```

Pass visible labels as text. Give every icon action an accessible name. Use a native form for submit and a native details element for disclosure. Supply an existing live region to validation and clear it on correction. Keep private input out of messages. Use disabled for unavailable actions and aria-busy for work in progress. Use the native dialog and popover APIs for dismissal and focus return. Menus use a group of actions with normal Tab order. Arrow keys, Home and End also work. Tabs use roving focus with automatic activation.

[The storage meter](../docs/storage.md) is rendered from the same markup in portal.html and storageMeter function on both surfaces. A real workspace passes current Storage totals. The gallery explicitly passes a fixture. Use one meter per page.

Run components.spec.mjs and workspace.spec.mjs through the site's Playwright config. Compare 1280 × 780, 390 × 780 and 320 × 568 screenshots, expanded and collapsed, with and without reduced motion. Check keyboard, hover, active, disabled, invalid, focus and recovery states in the browser before native handoff. Document the build commit and any necessary platform adaptations.
