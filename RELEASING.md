# Releasing

```
npm version minor                 # or patch: sets the version, commits and tags it
git push --follow-tags
```

The tag makes `.github/workflows/build.yml` build every installer, publish them as a GitHub release, and update the Scoop and winget files. Run `git pull` afterwards to get those.

Scoop users get the new version from this repository straight away. For winget, send the files to Microsoft, who check every version. This opens a pull request from your GitHub account:

```
winget install Microsoft.WingetCreate   # only once
wingetcreate submit winget
```
