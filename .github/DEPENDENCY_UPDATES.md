# Dependabot security updates

FunBx uses Dependabot for npm security fixes. It updates the lockfile within the version ranges in `package.json`. Routine version updates are disabled. If the fix needs a major upgrade or falls outside those ranges, review it manually. The alert can stay open until a compatible fix is available.

## When a pull request needs attention

Open the latest **Dependency compatibility** run for the pull request (PR). In **Release policy check**, read the **Policy decision** step. It gives the reason and, for a release-age hold, the earliest eligible time.

| Result | What to do |
| --- | --- |
| `waiting` | Wait until the listed time. The daily recheck can retry the run. |
| `retry` | Check the registry error. Let the daily recheck retry or run **Recheck held Dependabot PRs** manually. |
| `approval` | Ask a reviewer with write access to review the current commit and submit a written approval. |
| `manual` | Resolve conflicting labels or investigate unsupported files, sources, or missing release dates. |
| `stale` or changed base | Rebase the PR on the current base branch. Rerunning an old workflow uses its original commits. |
| Failed or timed-out project checks | Inspect the failed job, fix the cause, and rerun all jobs. The PR and branch stay open. |
| Cancelled validation | Rerun all jobs for the current commits. |
| `ready` | Check the peer dependency and project jobs. The release policy alone does not authorize a merge. |

## Review an urgent fix

The default policy requires every new direct or transitive package version to be at least seven days old. The workflow compares the proposed lockfile with the base lockfile and checks public registry metadata before installation.

For an exception, assess the alert and the impact of waiting. The workflow cannot infer urgency from the vulnerability score. Its GitHub token lacks access to the alert details.

1. Apply exactly one label, `security-urgency:urgent` or `security-urgency:emergency`.
2. Have a human reviewer with repository write access review the exact head commit. Submit an **Approve** review with a written explanation. A comment alone is insufficient.
3. Confirm that the new run passes the release policy and both validation jobs.

The exception waives only the seven-day wait. Registry checks and compatibility checks still apply. A new commit requires fresh approval. A dismissed approval no longer counts. An outstanding request for changes blocks the exception and automatic merging.

Use `security-urgency:uncertain` to hold the PR for manual review. Remove conflicting labels before continuing. With no urgency label or only `security-urgency:standard`, the normal wait applies.

## What the workflows check

[Dependency compatibility](workflows/dependency-check.yml) runs for open, non-draft PRs from `dependabot[bot]` on a `dependabot/` branch in this repository. It checks supported dependency files only. A changed manifest needs a corresponding lockfile change. Opening, updating, reopening, or marking a PR ready for review starts validation. Urgency label changes and human approvals, requests for changes, and dismissals also start validation. Unrelated labels, comments, and bot reviews cannot replace the validation result.

The workflow uses Node.js 26 and loads policy helpers from the default branch.

1. **Release policy check** runs the policy tests and checks package releases.
2. **Peer dependency check** runs `npm ci --strict-peer-deps --ignore-scripts` and `npm ls --all`.
3. **Project checks and build** installs with lifecycle scripts enabled, checks the dependency tree, then runs `npm run lint` and `npm run build`. Lint warnings are advisory. A failing command blocks the merge.

[Resolve Dependabot PR](workflows/dependabot-automerge.yml) checks the current PR, commits, latest validation run, and release policy again. It waits for other PR checks and checks for outstanding requests for changes. If eligible, it approves and merges the PR. It deletes the branch only after a successful merge and only if the branch still points to the validated commit. Failed checks leave the PR and branch open.

## Retries and repository settings

[Recheck held Dependabot PRs](workflows/dependabot-recheck.yml) runs daily at 06:31 UTC or on manual dispatch. It retries eligible release-age holds and temporary verification failures for matching commits. It also checks for failed or timed-out release policy jobs. Manual review and approval holds need human action.

Automatic retries stop at 50 attempts or 30 days after the original run. Reopen the PR to start a fresh run. Existing PRs need a new event to use a newly introduced workflow. Disabling routine updates leaves existing PRs open.

For branch protection, require **Dependency release policy**, **Peer dependency check**, and **Project checks and build**. The first is a commit status published by the resolver. It can stay pending while the other two jobs are skipped. Require the status to enforce the wait.

Allow GitHub Actions to approve pull requests for automatic approval. Repository rules and enabled merge methods still apply. The workflows use `GITHUB_TOKEN`. GitHub can suppress downstream workflow triggers for changes made with that token. Check the deployment integration if a merge does not start a deployment.

## Test the policy locally

From the repository root, run the [policy tests](scripts/dependabot-policy.test.cjs) with Node.js 26.

```sh
node --test .github/scripts/dependabot-policy.test.cjs
```

The tests simulate GitHub and registry responses. They cover release age, reviewed exceptions, project selection, PR resolution, and retries without installing packages or changing live PRs.
