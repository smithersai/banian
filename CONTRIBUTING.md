# Contributing to Banian

The current write remote is [smithersai/banian on GitHub](https://github.com/smithersai/banian). GitHub Actions runs both web and Mac checks. Installing hosting tools does not change the write remote.

For the planned move, wait for the verified canonical HTTPS address and cutover notice. The Git endpoint ends with `/v1/git/smithersai/banian.git`. Do not guess the host. During the write freeze keep working locally and hold pushes. Never put access tokens in remote URLs.

After cutover, leave your existing remote intact. Add the published address as a separate remote and compare the commits before pushing.

```sh
git remote add banian "$BANIAN_GIT_URL"
git fetch banian
git log --oneline --left-right HEAD...banian/main
```

Use a Git credential helper with a repository-scoped Hub token. For write access request a maintainer grant. Once you have integrated the latest work, push only the intended fast-forward with `git push banian HEAD:refs/heads/main`. Branches are supported. Do not push tags, LFS objects, deletions or history rewrites. If a push loses its reply, fetch and compare the branch ID before retrying. Report missing or different mirror commits rather than pushing directly to GitHub.

See [development and tests](DEVELOPMENT.md) and the [operator procedure](ops/hosting/README.md).
