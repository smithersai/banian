# Connect a local agent on Mac

Open a Git checkout in Banian for Mac. You can edit and save without pairing. If you only want a guide for a browser tab, follow the [browser instructions](../docs/mcp.md).

**Approval covers the project, including other branches.** An approved client can read files, change private edits, navigate the shared workspace and see drafts, discussions and run results. It cannot use this connection to approve other clients, enable sync or start jobs. Permissions you give an agent separately, such as shell access, are independent.

Pairing works on this Mac without a Banian account or a network. Check where your agent sends context before connecting. Offline inference requires a local model.

## Invite and approve

1. Select **Connect agent**. Check the project name, then choose **Create invitation**. If an agent is already connected, open **Agents** beside the count instead.
2. Choose **Copy command**. Give it only to the intended local client through a private channel. Replace `NAME` with a short name such as `Moss`. The client has three minutes to request access. Keep both the command and its one-time reply out of chats and logs.
3. Compare the name and code shown in Banian with the client. The client supplies its own name. If either differs, choose **Cancel invitation**. In a short window, scroll down inside the panel or make the window taller to see this button below **Approve matching code**.
4. If both match, choose **Approve matching code** yourself. The panel closes. With one connected client, the button reads **Agents · 1**.

**Closed the panel by mistake?** The invitation stays active after **×** or Escape. Reopen the panel to cancel it or choose **New invitation** to replace the pending request. Both actions leave previously approved clients connected.

For a local stdio MCP client, use the same helper executable and absolute checkout path from the invitation. Start the helper with `mcp --repo /absolute/path/to/project` and pass the reply's `data.token` privately as `GROVE_AGENT_TOKEN` to that process. If you use a custom `GROVE_HOME`, the app and helper must use the same directory. Ask the client to call `grove_action` with `{"action":"state"}` and confirm the project and branch before editing.

## Disconnect and check your work

Open **Agents** and choose **Disconnect** beside the intended name. The next workspace request from that client should be refused. Other approved clients stay connected. Disconnecting keeps saved private edits. It cannot recall information the client already received. To reconnect after disconnect or 30 idle days, create a new invitation and verify the match again.

Try this first in a disposable checkout with a committed `note.txt` containing `seed` and two branches, `main` and `canopy`. Select `canopy` in Banian. Ask the approved client to save `oak` as a private edit there. Disconnect and reopen the same checkout with the same Banian data folder. Check that `canopy` shows `oak`, while `main` and the file on disk still contain `seed`. On a second visit, pair again and verify `oak` before making another edit.
