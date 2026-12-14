package broadcast

import (
	"fmt"
	"html"
	"strings"
)

const senderFooter = "Gamma Systems Pty Ltd · ABN 52 682 863 690 · shorted.com.au · support@shorted.com.au"

// defaultSiteURL is used when the caller passes an empty siteURL (tests, local).
const defaultSiteURL = "https://shorted.com.au"

// siteBase normalises the site URL to an absolute origin with no trailing slash.
func siteBase(siteURL string) string {
	s := strings.TrimRight(strings.TrimSpace(siteURL), "/")
	if s == "" {
		return defaultSiteURL
	}
	return s
}

// brandHeader renders the Shorted logo lockup (mascot mark + wordmark) for the
// Melbourne Terminal dark email shell. The mark is a ~2.8KB PNG served from the
// web app; the wordmark is live text so the brand still reads if images are blocked.
func brandHeader(siteURL string) string {
	base := siteBase(siteURL)
	return fmt.Sprintf(`<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;border-bottom:1px solid #352e27;padding-bottom:16px"><tr>`+
		`<td style="vertical-align:middle"><a href="%s" style="text-decoration:none"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>`+
		`<td style="vertical-align:middle;padding-right:10px"><img src="%s/email/logo.png" width="34" height="29" alt="Shorted" style="display:block;border:0;outline:none;height:29px;width:34px"/></td>`+
		`<td style="vertical-align:middle;font-size:16px;font-weight:700;letter-spacing:3px;color:#ffac4d;text-transform:uppercase;font-family:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">Shorted</td>`+
		`</tr></table></a></td>`+
		`<td align="right" style="vertical-align:middle;font-size:11px;letter-spacing:1.6px;color:#a39a75;text-transform:uppercase;font-family:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">ASX Short Interest</td>`+
		`</tr></table>`, base, base)
}

// RenderHTML wraps body HTML in the Melbourne Terminal dark shell with a compliant
// footer. siteURL is the public origin (PUBLIC_SITE_URL) used for absolute asset
// links; unsubURL is the per-recipient tokenised unsubscribe link.
//
// Palette mirrors web/src/@/lib/design-tokens.ts (dark CRT phosphor theme):
//   - background: #0d0d0d (hsl 0 0% 5%)
//   - foreground: #e8deb5 (hsl 48 52% 81%)
//   - muted-foreground: #a39a75 (hsl 48 20% 55%)
//   - border: #352e27 (hsl 32 15% 18%)
//   - primary: #ffac4d (hsl 32 100% 65%)
//
// Email-client robustness: the dark canvas is painted by a full-width bgcolor
// TABLE (Gmail/Outlook drop a background set only on <body>), the fixed width
// comes from an MSO ghost table (Outlook's Word engine ignores max-width on a
// div), and the inner div carries its own text colour so headings/footer stay
// warm-sand-on-CRT-black even if the client strips <body> styles.
func RenderHTML(siteURL, title, bodyHTML, unsubURL string) string {
	u := html.EscapeString(unsubURL)
	base := siteBase(siteURL)
	return fmt.Sprintf(`<!doctype html><html lang="en-AU" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta http-equiv="X-UA-Compatible" content="IE=edge"/><title>%s</title></head>
<body style="margin:0;padding:0;background:#0d0d0d;color:#e8deb5;font-family:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">
<table role="presentation" width="100%%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0d0d0d" style="background:#0d0d0d;margin:0;padding:0"><tr><td align="center" style="padding:0">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<div style="max-width:600px;margin:0 auto;padding:28px 24px;color:#e8deb5;text-align:left">
%s
<h1 style="font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:600;line-height:1.22;letter-spacing:-0.015em;color:#e8deb5;margin:0 0 14px">%s</h1>
<div style="font-family:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.65;color:#e8deb5">%s</div>
<hr style="border:none;border-top:1px solid #352e27;margin:32px 0 20px"/>
<div style="font-family:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;line-height:1.65;color:#a39a75">
<p style="margin:0 0 8px">%s</p>
<p style="margin:0 0 8px">General market information only, not personal financial advice. <a href="%s/methodology" style="color:#a39a75;text-decoration:underline">Methodology</a> · <a href="%s/disclaimer#report-corrections" style="color:#a39a75;text-decoration:underline">Corrections</a>.</p>
<p style="margin:0">Subscribed via shorted.com.au · <a href="%s" style="color:#ffac4d;text-decoration:underline">Unsubscribe</a></p>
</div></div>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`, html.EscapeString(title), brandHeader(siteURL), html.EscapeString(title), bodyHTML, senderFooter, base, base, u)
}

// RenderText is the plaintext alternative.
func RenderText(title, bodyText, unsubURL string) string {
	return fmt.Sprintf("%s\n\n%s\n\n—\n%s\nUnsubscribe: %s\n", title, bodyText, senderFooter, unsubURL)
}
