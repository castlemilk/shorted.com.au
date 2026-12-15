# Renderer adapters

Select the renderer requested by the user or already used by the project. These are execution adapters under the same editorial and QA contract, not two competing skill copies. Inspect the installed version, local commands and licensing before running software; no renderer switch should bypass an access or approval restriction.

## Kinetograph

Official project: https://github.com/0xS4N4TG/kinetograph . Read its installed skill at `packages/cli/skills/kinetograph/SKILL.md` and actual CLI help. Pin the version used in the project and record it. Do not copy an installation command or renderer API from a stale transcript. Its licence may impose commercial-use conditions: verify the current terms and the user's eligibility before adoption, rather than assuming an open repository means unrestricted use.

Use native text, shapes, images, sequences and audio supported by that version. Data graphics must bind to the verified claim ledger. Give persistent audio clips stable identities; verify clip count and timing instead of assuming component rerenders are harmless. Keep scene-local timing explicit and test crossfades at both boundaries.

Run the available type/check, lint, frame-strip and diagnostic commands before full render. Sample a representative motion-and-audio clip. Inspect final decode, durations and loudness independently with FFmpeg, even if the renderer says `audio=true`. Save the renderer's version, command and logs with the project. If only CPU/software rendering is available, reduce proof resolution and estimate full render time; don't claim GPU acceleration or alter system security to obtain it.

## Existing results studio

Read [studio-adapter.md](studio-adapter.md) only when using the existing OpenMontage-based `shorted-results` pack. Its schema, binding gates, approval state and CLI are adapter-specific. Resolve the actual studio location on the selected executor. A path on the owner's Mac is not available in a cloud container by implication.

Keep the studio's stage invariants and approval gates. Changes to a source, storyboard, asset or voice invalidate dependent stages. Do not blindly retry stages with uncertain side effects. Inspect actual state and cached takes first. The skill itself does not install, upgrade or migrate OpenMontage code into this repository.

For a new renderer, retain these artifacts: claim ledger, production plan, original/prompts/asset manifest, timed narration, captions, reusable layout/motion components, final export and QA receipt. Never lower evidence or playback standards to satisfy an adapter.

## Event film (studio `tools/shorted_event`)

For a story about events (a crash, a raid, a raising) rather than a results season. A claim ledger
(`artifacts/claims.json` → `ledger.json`) replaces the dossier, so filing figures, MCP series values and derived values
(percent change, midpoint cut, "highest since", T+4 publication date) bind the same way: `{{claim|format}}`. It reuses
the studio's formatters, lint, Gemini voice and Whisper checks, and renders with `remotion-composer/src/event/`
(native SVG charts and type over BrandBrain art; `EventFilm` 16:9 and `EventShort` 9:16 from one component).
Stages, timings and the art workflow: `~/projects/shorted-studio/tools/shorted_event/README.md`. Run `stills` (one
settled frame per scene in seconds) before every full render; it is the motion proof's cheap first pass.

## Planck (where the field guide's films are built now)

Since 12 Dec 2026, the field guide's films are edited, rendered, reviewed, signed off and published in Planck (the
`planck-video-studio` skill in `~/projects/planck/.agents/skills/planck/`): the Shorts in Planck's own kit, the long
films in its paper look (one `paper` layer per scene, `page` turns, paper captions). Planck draws every frame itself,
in the editor and in the master render, so Remotion renders no new film. The studio still researches: the claim
ledger, the narration and the timing stay in `tools/shorted_event`. A studio cut moves into Planck with
`tools/publishers/planck_edit.py --look paper` and Planck's `scripts/import-video-edit.ts`, and is edited in Planck
from then on. Record its research there (`record_video_research`, taking claims the Knowledge Graph already holds),
pass `review_video_edit` and `review_video_metadata`, then `render_video`. The owner chooses the master and signs off.
