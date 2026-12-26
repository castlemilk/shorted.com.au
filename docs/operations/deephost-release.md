# Releasing the site to DeepHost

Every merge to main releases the site twice: to Vercel (`deploy-vercel-prod`) and to DeepHost
(`deploy-deephost-prod`), both in `.github/workflows/terraform-deploy.yml`. Which one draws a page is
decided for each visitor by the Flaggr flag `shorted-web-deephost-primary`. A release never changes that.

## How DeepHost knows the job

There is no credential to set. Cuttlefish signs a five-minute identity token for the job, the same way
it signs the job in to Google Cloud. It says which Cuttlefish project, repository, branch, workflow file and
job it is. DeepHost's console compares it with the entry for `shorted-web` in
`internal/console/publishers.json` (castlemilk/deephost), and gives back a five-minute token that can push
this app's image, another that can deploy it, and a third that can write the settings the entry lists:
`FLAGGR_API_KEY` and `FLAGGR_SERVICE_ID`. None can touch another app, this app's domains, or its other
settings, and none can read a setting.

Cuttlefish vouches only for a push to main, or a re-run of one. A pull request, another branch, or the
workflow started by hand cannot release to DeepHost: started by hand, the job skips with a warning.

If the job says that DeepHost does not accept it, the entry does not match (a renamed job, workflow, repository or
project), or the console that has the entry is not live.

## Settings the site itself reads

They live on DeepHost, on the app. The release writes two of them, `FLAGGR_API_KEY` and `FLAGGR_SERVICE_ID`,
from Cuttlefish, and only when the live site says that Flaggr does not answer it (`/api/flags`), because a
write restarts that version. It keeps the rest as they are and cannot change them, so another setting that
changes on Vercel has to be changed on DeepHost too, on the app's page in its console. Do both for
`NEXTAUTH_SECRET`, `SHORTED_SSR_BYPASS_SECRET` and the Stripe settings: two values that differ sign people
out on one side only.

On 2026-12-26 these were on Vercel and probably not on DeepHost:

| Setting | Without it on DeepHost |
| --- | --- |
| `CHAT_SERVICE_INTERNAL_URL` | Ask AI chat does not answer |
| `RESEND_API_KEY` | No email is sent from there: address verification, portfolio digests, waitlist, billing |
| `RESEND_FROM`, `RESEND_TO` | The defaults in the code are used |
| `EMAIL_IMG_SECRET` | The pictures in emails do not load |
| `REDIS_URL` | Pages work, more slowly: no shared cache, and no rate limits |

Signing in, dashboards, portfolios and Discord settings need `AUTH_FIREBASE_PRIVATE_KEY`. Analytics
(`NEXT_PUBLIC_GA_*`, `NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_*`) are baked in at build time and this
build does not get them, so visits that DeepHost serves are not counted.

## Pages that refresh themselves

The build gets no answer from the API, so it draws these pages without data. The image leaves those
copies out (`scripts/drop-refreshing-pages.mjs`), and each running copy of the site draws a page in full
for its first visitor, who waits a little longer for it. The strategy pages keep theirs, because Next
answers 404 without it: the first visit to one can still show no data.

## What it checks

1. **Before the build**: DeepHost accepts the job, and takes the Flaggr settings if it needs them.
2. **After the deploy** (`scripts/smoke-deephost-web.mjs`): DeepHost's pages and their files; whether the
   new version can read Flaggr; and the same pages and files through shorted.com.au as the person the flag
   sends to DeepHost. That last one is the fault of 2026-12-24, when the site lost its styling.

There is no step on DeepHost between a new version and its visitors, so a failed check turns the job red
and leaves the new version up. To send everyone back to Vercel, turn `shorted-web-deephost-primary` off in
Flaggr: it takes 30 seconds.
