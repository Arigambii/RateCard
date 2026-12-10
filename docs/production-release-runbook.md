# RateCard Production Release Runbook

## Routine application releases

1. Develop on a feature branch.
2. Merge into develop after CI passes.
3. Test the staging application.
4. Merge develop into main through a pull request.
5. Open GitHub Actions > Release RateCard Production.
6. Select main, enter a new release version and choose auto.
7. Run the workflow and review its final result.

The workflow detects affected applications, deploys them,
verifies production services and publishes the release tag.

## Deployment modes

- plan: read-only deployment preview.
- auto: selectively deploy affected applications.
- all: deploy every production server application.
- admin: deploy administration only when other changes
  do not require deployment.

## Database changes

Database migrations remain a separate controlled operation.

Review migrations, establish a suitable backup, apply them
to staging, test compatibility and apply approved changes
to production before confirming the migration checkbox.

Never confirm migrations that have not been applied.

## Failed or interrupted releases

A persistent Git tag named
ratecard-production-in-progress records incomplete releases.

If a release fails:

1. Inspect the GitHub Actions failure logs.
2. Correct the underlying issue.
3. Test corrections in staging and promote them to main.
4. Start a new production workflow using all mode.
5. Use the intended release version if it was not published.
6. Reconfirm any applicable database migration requirements.

Do not rerun individual failed jobs from an old workflow.
Start a fresh workflow against the current main branch.

A successful release atomically publishes the release tag
and removes the incomplete deployment marker.

Do not manually delete the marker merely to bypass recovery.

## Rollback

There is no automatic database rollback.

Application rollback requires selecting compatible previous
Worker versions or preparing a corrective Git release.

After rollback, reconcile the deployed state and execute
a full application deployment before establishing a new
successful release baseline.

## Release tag meaning

Version tags represent successful server application
deployment and automated health verification.

They do not represent iOS or Android app-store publication,
comprehensive security certification or database restoration
verification.

Mobile distribution is managed separately.
