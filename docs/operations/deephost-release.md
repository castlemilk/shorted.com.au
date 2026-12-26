# Releasing the site to DeepHost

Every merge to main releases the site twice: to Vercel (`deploy-vercel-prod`) and to DeepHost
(`deploy-deephost-prod`), both in `.github/workflows/terraform-deploy.yml`. Which one draws a page is
decided for each visitor by the Flaggr flag `shorted-web-deephost-primary`. A release never changes that.

## What it needs

The job runs on Cuttlefish, so its secrets live there and not in GitHub. Sign in with
`cuttle login --project shorted`, then for each one paste the value when it waits:

```bash
read -rs V && printf '%s' "$V" | cuttle secrets set NAME --project shorted
```

| Name | What it is | Without it |
| --- | --- | --- |
| `DEEPHOST_API_TOKEN` | A DeepHost token that can deploy `shorted-web` | DeepHost is not released. The job stays green, with a warning |
| `DEEPHOST_REGISTRY_PASSWORD` | The password of DeepHost's image registry | The same |
| `DEEPHOST_CP` | The control plane's address, as a Mac outside the cluster reaches it: https, or a private network | The job tries the name that only answers inside the cluster, and stops before the build |

## Settings the site itself reads

The job sends DeepHost the settings in `DEEPHOST_RUNTIME_ENV_KEYS` (`scripts/deephost-deploy-web.mjs`).
One that Cuttlefish does not have is not sent: DeepHost keeps the value it already has, which may be
none, and the job's log names it. On 2026-12-26 these were on Vercel and not in Cuttlefish:

| Setting | Without it on DeepHost |
| --- | --- |
| `CHAT_SERVICE_INTERNAL_URL` | Ask AI chat does not answer |
| `RESEND_API_KEY` | No email is sent from there: address verification, portfolio digests, waitlist, billing |
| `RESEND_FROM`, `RESEND_TO` | The defaults in the code are used |
| `EMAIL_IMG_SECRET` | The pictures in emails do not load |
| `REDIS_URL` | Pages work, more slowly: no shared cache, and no rate limits |

`AUTH_FIREBASE_PRIVATE_KEY` is on neither path. Signing in, dashboards, portfolios and Discord
settings need it on DeepHost, where it has to be set by hand. Analytics
(`NEXT_PUBLIC_GA_*`, `NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_*`) are baked in at build time and this
build does not get them, so visits that DeepHost serves are not counted.

## What it checks

1. **Before the build**: the control plane answers from the machine the job is on.
2. **After the deploy** (`scripts/smoke-deephost-web.mjs`): DeepHost's pages and their files; whether the
   new version can read Flaggr; and the same pages and files through shorted.com.au as the person the flag
   sends to DeepHost. That last one is the fault of 2026-12-24, when the site lost its styling.

There is no step on DeepHost between a new version and its visitors, so a failed check turns the job red
and leaves the new version up. To send everyone back to Vercel, turn `shorted-web-deephost-primary` off in
Flaggr: it takes 30 seconds.

## Start one

A merge to main does. So does running the workflow by hand, which only the owner can do on main.
