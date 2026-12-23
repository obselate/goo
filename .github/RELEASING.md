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
5. Check the release-candidates and android-package artifacts. Confirm all package,
   clean consumer, template, DevTools, native rebuild and Android payload gates passed.
6. Tag the checked merge commit and push it:

   ```sh
   git tag -a vX.Y.Z <merge-sha> -m "Goo X.Y.Z"
   git push origin vX.Y.Z
   ```

The tag run rebuilds and checks packages, publishes to NuGet.org, and creates
the GitHub Release. Require a green tag run before reporting the release complete.
