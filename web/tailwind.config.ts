/** @type {import('tailwindcss').Config} */

import { fontFamily } from "tailwindcss/defaultTheme"
import plugin from "tailwindcss/plugin"

/*
 * The UI uplift gate (src/config/ui-variant.mjs, docs/feature/ui-uplift).
 *
 * <html data-ui="uplift"> switches a visitor to the uplift; without it the site
 * is exactly as it was (classic). This config is classic's, with two kinds of
 * addition:
 *
 * 1. New names (colours, type steps, shadows, durations, the three variants).
 *    Nothing classic writes uses them, so classic's stylesheet only gains rules.
 * 2. Existing utilities whose meaning the uplift changes (the radius scale,
 *    font-mono, ease-out, text-primary, the old accent as text and edge, the
 *    amber glows). Each reads a private `--ui-*` variable with classic's own
 *    value as the var() fallback: `rounded-md` is
 *    `var(--ui-radius-md, calc(var(--radius) - 2px))`. The `--ui-*` names are
 *    declared ONLY under [data-ui="uplift"] (globals.css), so in classic the
 *    fallback is the value, resolved exactly where classic resolved it.
 */

/** A colour utility that reads an HSL-triplet token and takes an opacity (`bg-loss/15`). New names only. */
const token = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

/** A numbered ramp: `ramp("chart", 1, 8)` gives `{ 1: token("chart-1"), ... }`. */
const ramp = (prefix: string, from: number, to: number) =>
  Object.fromEntries(
    Array.from({ length: to - from + 1 }, (_, i) => [from + i, token(`${prefix}-${from + i}`)]),
  );

/**
 * An existing colour utility whose colour the uplift changes: classic's
 * `hsl(var(--base))`, unless the uplift declares `ui`. A plain string, written
 * with no space after the comma: Tailwind then emits `color: hsl(...)` alone,
 * as it did for classic's string, and still applies a modifier
 * (`text-primary/80`). A function colour would add `--tw-text-opacity: 1` to
 * every such rule in classic.
 */
const gatedColor = (ui: string, base: string) => `hsl(var(${ui},var(${base})))`;

/** The three variants the gate adds (GATE.md section 3.4). */
const uiVariants = plugin(({ addVariant, addComponents }) => {
  // A class for the uplift only: `uplift:bg-card`. The `html` type selector
  // is load-bearing: it makes the rule (0,2,1), so one `uplift:` class beats
  // every classic class of (0,2,0) in both schemes, `dark:x` included.
  // Tailwind emits `dark:` (and breakpoint+state pairs like `sm:hover:`)
  // AFTER plugin variants, so at (0,2,0) classic's dark colour would win in
  // the dark uplift. Classic three-part rules (`group-hover:`, `dark:hover:`)
  // still win; give the uplift its own (`uplift:hover:`). The attribute only
  // ever sits on <html>. Guarded by uplift-variant-cascade.test.ts.
  addVariant("uplift", 'html[data-ui="uplift"] &');
  // The uplift in dark, for a dark value that differs from what the token
  // already gives. (0,3,0), so it beats `uplift:` by specificity alone. Never
  // stack `uplift:dark:` (both marks sit on <html>, so as two ancestors they
  // never match). The second form serves a subtree that forces the dark
  // theme with its own `.dark` class.
  addVariant("uplift-dark", ':is([data-ui="uplift"].dark, [data-ui="uplift"] .dark) &');
  // A class for classic only: `classic:font-serif`.
  addVariant("classic", ':root:not([data-ui="uplift"]) &');
  // The uplift's page measure: 1344px of content inside a fluid gutter
  // (classic's is 1400px inside 2rem). After the core container, at its
  // specificity, so a caller's own px-* or max-w-* still wins.
  addComponents({
    ':where([data-ui="uplift"]) .container': {
      paddingRight: "clamp(1rem, 4vw, 2rem)",
      paddingLeft: "clamp(1rem, 4vw, 2rem)",
    },
    "@media (min-width: 1344px)": {
      ':where([data-ui="uplift"]) .container': { maxWidth: "1344px" },
    },
  });
});

module.exports = {
  darkMode: ["class"],
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './app/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
  ],
  // Optimize CSS output
  corePlugins: {
    preflight: true,
  },
  // Remove unused styles more aggressively
  safelist: [
    // Keep these classes even if not detected
    'dark',
    'loaded',
    // Animation utilities
    'animate-in',
    'fade-in',
    'slide-in-from-bottom-2',
    'slide-in-from-bottom-3',
    'slide-in-from-bottom-4',
    'slide-in-from-bottom-5',
    'slide-in-from-left-2',
    'slide-in-from-top-2',
    'zoom-in-95',
    // Terminal effects
    'text-glow',
    'box-glow',
    'scanlines',
    'phosphor-in',
  ],
  theme: {
  	container: {
  		center: true,
  		padding: '2rem',
  		screens: {
  			'2xl': '1400px'
  		}
  	},
  	extend: {
  		fontFamily: {
  			sans: [
  				'var(--font-sans)',
                    ...fontFamily.mono
                ],
  			display: [
  				'var(--font-display)',
                    ...fontFamily.sans
                ],
  			// Classic sets figures in the app face (--font-sans is Plex there);
  			// the uplift sets them in --font-mono (Plex) under an Inter body.
  			mono: [
  				'var(--ui-font-mono, var(--font-sans))',
                    ...fontFamily.mono
                ],
  			serif: [
  				'var(--font-serif)',
  				'Georgia',
  				'serif'
                ]
  		},
  		colors: {
  			border: {
  				DEFAULT: 'hsl(var(--border))',
  				subtle: token('border-subtle'),
  				strong: token('border-strong')
  			},
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))',
  				ink: token('primary-ink'),
  				soft: token('primary-soft')
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			// New names, the uplift's vocabulary (CONTRACT.md). Classic never
  			// writes them; their tokens are declared in both looks.
  			sunken: token('sunken'),
  			gain: {
  				DEFAULT: token('gain'),
  				soft: token('gain-soft')
  			},
  			loss: {
  				DEFAULT: token('loss'),
  				soft: token('loss-soft')
  			},
  			info: token('info'),
  			warn: token('warn'),
  			chart: {
  				...ramp('chart', 1, 8),
  				grid: token('chart-grid'),
  				axis: token('chart-axis'),
  				band: token('chart-band'),
  				cursor: token('chart-cursor')
  			},
  			heat: {
  				...ramp('heat', 0, 4),
  				ink: token('on-heat')
  			},
  			tm: {
  				flat: token('tm-flat'),
  				'gain-1': token('tm-gain-1'),
  				'gain-2': token('tm-gain-2'),
  				'gain-3': token('tm-gain-3'),
  				'loss-1': token('tm-loss-1'),
  				'loss-2': token('tm-loss-2'),
  				'loss-3': token('tm-loss-3'),
  				ink: token('on-tm-strong')
  			}
  		},
  		// Coral as text is the ink, never the fill (the fill is 2.98:1 on the
  		// light page): in the uplift `text-primary` reads --primary-ink. The old
  		// rust accent as text and as an edge became coral in the uplift.
  		textColor: {
  			primary: {
  				DEFAULT: gatedColor('--ui-text-primary', '--primary'),
  				foreground: 'hsl(var(--primary-foreground))',
  				ink: token('primary-ink'),
  				soft: token('primary-soft')
  			},
  			accent: {
  				DEFAULT: gatedColor('--ui-text-accent', '--accent'),
  				foreground: 'hsl(var(--accent-foreground))'
  			}
  		},
  		borderColor: {
  			accent: {
  				DEFAULT: gatedColor('--ui-border-accent', '--accent'),
  				foreground: 'hsl(var(--accent-foreground))'
  			}
  		},
  		// The uplift's type steps. A step carries its line height, tracking and
  		// weight. lib/utils.ts tells tailwind-merge these are sizes.
  		fontSize: {
  			display: ['4rem', { lineHeight: '1', letterSpacing: '-0.03em', fontWeight: '600' }],
  			h1: ['clamp(2rem, 1.45rem + 2.3vw, 2.75rem)', { lineHeight: '1.1', letterSpacing: '-0.03em', fontWeight: '600' }],
  			h2: ['1.5rem', { lineHeight: '1.875rem', letterSpacing: '-0.02em', fontWeight: '600' }],
  			h3: ['1.125rem', { lineHeight: '1.5rem', letterSpacing: '-0.01em', fontWeight: '600' }],
  			label: ['0.8125rem', { lineHeight: '1.125rem', fontWeight: '500' }],
  			kicker: ['0.6875rem', { lineHeight: '1.2', letterSpacing: '0.1em', fontWeight: '600' }],
  			'figure-lg': ['2rem', { lineHeight: '2.25rem', fontWeight: '500' }]
  		},
  		transitionTimingFunction: {
  			out: 'var(--ui-ease-out, cubic-bezier(0, 0, 0.2, 1))'
  		},
  		transitionDuration: {
  			fast: 'var(--dur-fast)',
  			base: 'var(--dur-base)',
  			slow: 'var(--dur-slow)'
  		},
  		// The uplift's scale is 4, 8, 12 (--radius), 16 and 20; xl and 2xl are
  		// Tailwind's own in classic.
  		borderRadius: {
  			lg: 'var(--radius)',
  			md: 'var(--ui-radius-md, calc(var(--radius) - 2px))',
  			sm: 'var(--ui-radius-sm, calc(var(--radius) - 4px))',
  			xl: 'var(--ui-radius-xl, 0.75rem)',
  			'2xl': 'var(--ui-radius-2xl, 1rem)'
  		},
  		// The amber glows are classic's; the uplift has none (--ui-glow is an
  		// empty shadow there).
  		boxShadow: {
  			'amber-sm': 'var(--ui-glow, 0 0 10px -3px hsl(32 100% 65% / 0.3))',
  			'amber': 'var(--ui-glow, 0 0 20px -5px hsl(32 100% 65% / 0.4))',
  			'amber-lg': 'var(--ui-glow, 0 0 30px -5px hsl(32 100% 65% / 0.5))',
  			'amber-glow': 'var(--ui-glow, 0 0 0 1px hsl(32 100% 65% / 0.2)), var(--ui-glow, 0 0 30px -5px hsl(32 100% 65% / 0.4))',
  			'terminal-inset': 'var(--ui-glow, inset 0 0 20px -10px hsl(32 100% 65% / 0.2))',
  			// The uplift's: the top edge a raised surface catches, and the lift
  			// under a popover, a menu or a dialog.
  			highlight: 'inset 0 1px 0 hsl(var(--highlight))',
  			pop: 'var(--shadow-pop)'
  		},
  		keyframes: {
  			'accordion-down': {
  				from: {
  					height: 0
  				},
  				to: {
  					height: 'var(--radix-accordion-content-height)'
  				}
  			},
  			'accordion-up': {
  				from: {
  					height: 'var(--radix-accordion-content-height)'
  				},
  				to: {
  					height: 0
  				}
  			},
  			shimmer: {
  				'0%': {
  					backgroundPosition: '-200% 0'
  				},
  				'100%': {
  					backgroundPosition: '200% 0'
  				}
  			},
  			'pulse-glow': {
  				'0%, 100%': {
  					opacity: '0.4',
  					transform: 'scale(1)'
  				},
  				'50%': {
  					opacity: '0.8',
  					transform: 'scale(1.05)'
  				}
  			},
  			float: {
  				'0%, 100%': {
  					transform: 'translateY(0)'
  				},
  				'50%': {
  					transform: 'translateY(-5px)'
  				}
  			},
  			'slide-up-fade': {
  				'0%': {
  					opacity: '0',
  					transform: 'translateY(10px)'
  				},
  				'100%': {
  					opacity: '1',
  					transform: 'translateY(0)'
  				}
  			},
  			'glow-pulse': {
  				'0%, 100%': {
  					boxShadow: '0 0 20px 0 hsl(32 100% 65% / 0.3)'
  				},
  				'50%': {
  					boxShadow: '0 0 40px 5px hsl(32 100% 65% / 0.5)'
  				}
  			},
  			'cursor-blink': {
  				'0%, 50%': {
  					opacity: '1'
  				},
  				'51%, 100%': {
  					opacity: '0'
  				}
  			},
  			'phosphor-in': {
  				'0%': {
  					opacity: '0',
  					filter: 'blur(2px)'
  				},
  				'100%': {
  					opacity: '1',
  					filter: 'blur(0)'
  				}
  			},
  			'text-glow-pulse': {
  				'0%, 100%': {
  					textShadow: '0 0 4px hsl(32 100% 65% / 0.4)'
  				},
  				'50%': {
  					textShadow: '0 0 8px hsl(32 100% 65% / 0.6), 0 0 16px hsl(32 100% 65% / 0.3)'
  				}
  			},
  			'scanline': {
  				'0%': {
  					transform: 'translateY(0)'
  				},
  				'100%': {
  					transform: 'translateY(4px)'
  				}
  			},
  			// The picks desk (components/picks): the desk switches on, the gauge
  			// needle settles, the readouts tick in. Entrances only, each under
  			// 600ms, `backwards` fill so the natural state is the end state and
  			// nothing is left carrying a filter or a transform.
  			'phosphor-warm': {
  				'0%': {
  					opacity: '0.45',
  					filter: 'blur(var(--phosphor-blur, 0px))'
  				},
  				'100%': {
  					opacity: '1',
  					filter: 'blur(0)'
  				}
  			},
  			'needle-settle': {
  				'0%': {
  					transform: 'translateX(-12px)'
  				},
  				'65%': {
  					transform: 'translateX(2px)'
  				},
  				'100%': {
  					transform: 'translateX(0)'
  				}
  			},
  			// A stroke draws from its start to its end: paths carry
  			// pathLength="1" and stroke-dasharray 1, so one keyframe fits every length.
  			'trace-draw': {
  				'0%': {
  					strokeDashoffset: '1'
  				},
  				'100%': {
  					strokeDashoffset: '0'
  				}
  			},
  			'fade-in': {
  				'0%': {
  					opacity: '0',
  					transform: 'translateY(10px)'
  				},
  				'100%': {
  					opacity: '1',
  					transform: 'translateY(0)'
  				}
  			}
  		},
  		animation: {
  			'accordion-down': 'accordion-down 0.2s ease-out',
  			'accordion-up': 'accordion-up 0.2s ease-out',
  			shimmer: 'shimmer 2s infinite',
  			'pulse-glow': 'pulse-glow 3s ease-in-out infinite',
  			float: 'float 4s ease-in-out infinite',
  			'slide-up-fade': 'slide-up-fade 0.4s ease-out',
  			'glow-pulse': 'glow-pulse 2s ease-in-out infinite',
  			'cursor-blink': 'cursor-blink 1s step-end infinite',
  			'phosphor-in': 'phosphor-in 0.3s ease-out forwards',
  			'text-glow-pulse': 'text-glow-pulse 2s ease-in-out infinite',
  			'scanline': 'scanline 0.1s linear infinite',
  			'fade-in': 'fade-in 0.5s ease-out forwards',
  			'fade-in-delay': 'fade-in 0.5s ease-out 0.1s forwards',
  			'phosphor-warm': 'phosphor-warm 0.32s ease-out backwards',
  			'needle-settle': 'needle-settle 0.48s cubic-bezier(0.22, 1, 0.36, 1) backwards',
  			'trace-draw': 'trace-draw 0.36s ease-out backwards'
  		}
  	}
  },
  plugins: [require("tailwindcss-animate"), require('@tailwindcss/typography'), uiVariants],
}