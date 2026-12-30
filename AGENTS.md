# Banian ownership

This is the source of truth for **all Banian UI**. Change the website, browser workspace, design system, pairing experience and web guides in [web](web/AGENTS.md) and [docs](docs). Change the native Zig and zgpui client in [desktop](desktop/AGENTS.md). The [Hub](https://github.com/smithersai/hub) backend owns Git hosting, the Zig core, CLI and native API. [SFS](https://github.com/smithersai/sfs) remains an independent library. Keep interfaces explicit and never vendor another checkout or put an app view in a backend.

Design, implement, deploy and review shared productivity features in the [web workspace](https://banian.ai/app/) first. Match that behavior in native with the same scenarios, screenshots and interaction checks at comparable sizes. Explain necessary platform differences. Keep both clients first class. The painted web homepage is separate. The planned multiplayer world is native-only.

For every feature document prerequisites, what stays local, what crosses the device boundary, the offline path and verification. Default to local without sign-in, relay or sync. Separate remote Git, cloud, agent grants and model providers. Never access local data without explicit selection. Keep edits on failure and provide safe, specific recovery. Distinguish unknown, estimated and measured values. See [storage](docs/storage.md) and the two app guides.

Follow [development and verification](DEVELOPMENT.md). Run the web suite for changes to shared art, flows and web code. Run the native checks for desktop, core pins and shared art. Check the built product and the galleries. Use only disposable fixtures and temporary homes. Never publish credentials, private data or build outputs.
