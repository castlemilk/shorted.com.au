# Releasing the site to DeepHost

Every merge to main releases the site twice: to Vercel (`deploy-vercel-prod`) and to DeepHost
(`deploy-deephost-prod`), both in `.github/workflows/terraform-deploy.yml`. Which one draws a page is
decided for each visitor by the Flaggr flag `shorted-web-deephost-primary`. A release never changes that.

## How DeepHost knows the job

There is no credential to set. Cuttlefish signs a five-minute identity token for the job, the same way
it signs the job in to Google Cloud. It says which Cuttlefish project, repository, branch, workflow file and
job it is. DeepHost's console compares it with the entry for `shorted-web` in
`internal/console/publishers.json` (castlemilk/deephost), and gives back a five-minute token that can push
this app's image, and another that can deploy it. Neither can touch another app, or this app's domains and
settings.

Cuttlefish vouches only for a push to main, or a re-run of one. A pull request, another branch, or the
workflow started by hand cannot release to DeepHost: started by hand, the job skips with a warning.

If the job says that DeepHost does not accept it, the entry does not match (a renamed job, workflow, repository or
project), or the console that has the entry is not live.

## Settings the site itself reads

They live on DeepHost, on the app. A release keeps them as they are and cannot change them, so a setting that
changes on Vercel has to be changed on DeepHost too, on the app's page in its console. Do both for
`NEXTAUTH_SECRET`, `FLAGGR_API_KEY`, `SHORTED_SSR_BYPASS_SECRET` and the Stripe settings: two values that differ
sign people out, or turn flags off, on one side only.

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

## What it checks

1. **Before the build**: DeepHost accepts the job.
2. **After the deploy** (`scripts/smoke-deephost-web.mjs`): DeepHost's pages and their files; whether the
   new version can read Flaggr; and the same pages and files through shorted.com.au as the person the flag
   sends to DeepHost. That last one is the fault of 2026-12-24, when the site lost its styling.

There is no step on DeepHost between a new version and its visitors, so a failed check turns the job red
and leaves the new version up. To send everyone back to Vercel, turn `shorted-web-deephost-primary` off in
Flaggr: it takes 30 seconds.
