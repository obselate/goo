# Releasing Goo

The repository owner must approve the milestone, regression evidence and known issues.
Before approval, do not open a release PR, bump versions, tag or publish.

After approval, use this command sequence:

```sh
dotnet run --project tools/Goo.Repo -- doctor
dotnet run --project tools/Goo.Repo -- check metadata
dotnet run --project tools/Goo.Repo -- pack
```

Use annotated `vX.Y.Z` tags from `main`. Do not move or reuse a published tag or
NuGet version.

## Versioning

- Use `PATCH` for compatible fixes and small features.
- Use `MINOR` for substantial feature batches.
- Keep versions below 1.0.0 until the versioning policy changes.
- Use `-name.number` for a prerelease.

## One-time NuGet setup

1. Create a NuGet.org trusted-publishing policy for the package owner.
2. Set owner `obselate`, repository `goo`, workflow `ci.yml`, environment `release`.
3. Set repository variable `NUGET_USER` to the NuGet.org profile name.

## Release steps

1. Run `dotnet run --project tools/Goo.RepositoryChecks -c Release -- release --dry-run X.Y.Z`
   to preview the changelog section without changing files.
2. Run `dotnet run --project tools/Goo.RepositoryChecks -c Release -- release --write X.Y.Z`
   to set `GooReleaseVersion` in `Directory.Build.props`, join `changelog.d/*.md` into the
   dated `CHANGELOG.md` section and delete the joined fragments. The tag workflow uses that
   section as the GitHub Release notes. Nothing else in the repository names the version.
3. Run the command sequence above.
4. Merge the release PR. Require green CI on the exact merge commit.
5. Check the `release-packages` artifact on that `main` run. It holds the seven
   packages that will be published. GitHub keeps it for 90 days.
6. Tag the checked merge commit and push it:

   ```sh
   git tag -a vX.Y.Z <merge-sha> -m "Goo X.Y.Z"
   git push origin vX.Y.Z
   ```

7. Approve the `release` environment on the tag run.

The tag run does not rebuild the packages. It takes them from the green `main`
run of the tagged commit, publishes them to NuGet.org and GitHub Packages, and
creates the GitHub Release and MCP Registry entry. If that commit has no green
`main` run, the tag run fails before asking for approval. Get the `main` run
green, then re-run the failed job on the tag run.

Require a green tag run before reporting the release complete.
