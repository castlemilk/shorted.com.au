import { ArrowRight, Bell, Download, Plus, Search, Settings2, Star, Trash2 } from "lucide-react";

import { Badge } from "~/@/components/ui/badge";
import { Button } from "~/@/components/ui/button";
import { Checkbox } from "~/@/components/ui/checkbox";
import { Field } from "~/@/components/ui/field";
import { Input } from "~/@/components/ui/input";
import { Label } from "~/@/components/ui/label";
import { RangeLinks } from "~/@/components/ui/range-links";
import { RangePicker } from "~/@/components/ui/range-picker";
import { SearchField } from "~/@/components/ui/search-field";
import { Segmented } from "~/@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/@/components/ui/select";
import { Switch } from "~/@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/@/components/ui/tabs";
import { Textarea } from "~/@/components/ui/textarea";
import { Toggle } from "~/@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "~/@/components/ui/toggle-group";

import { Section, Specimen } from "../showcase";

const VARIANTS = ["default", "outline", "secondary", "ghost", "link", "destructive"] as const;
const SIZES = ["sm", "default", "lg"] as const;
const TONES = ["neutral", "coral", "info", "gain", "loss", "warn"] as const;
const BADGE_VARIANTS = ["default", "secondary", "outline", "destructive"] as const;

const PERIODS = [
  { value: "1m", label: "1M" },
  { value: "3m", label: "3M" },
  { value: "6m", label: "6M" },
  { value: "1y", label: "1Y" },
  { value: "2y", label: "2Y" },
  { value: "max", label: "MAX" },
] as const;

const VIEWS = [
  { value: "change", label: "Change" },
  { value: "level", label: "Level" },
] as const;

/** The controls part of /design-system. Each component the kit gains is drawn here. */
export function ControlsSection() {
  return (
    <>
      <Section
        id="buttons"
        title="Buttons"
        intro="One primary per view. Icons passed as children size themselves: 16px on sm, 18px otherwise. Tab to a button to see its focus ring."
      >
        {VARIANTS.map((variant) => (
          <Specimen key={variant} name={`Button variant="${variant}"`} className="items-center">
            {SIZES.map((size) => (
              <Button key={size} variant={variant} size={size}>
                {size === "default" ? "Medium" : size === "sm" ? "Small" : "Large"}
              </Button>
            ))}
            <Button variant={variant} disabled>
              Disabled
            </Button>
          </Specimen>
        ))}
        <Specimen name="With icons" className="items-center">
          <Button>
            <Bell aria-hidden />
            Create alert
          </Button>
          <Button variant="outline">
            <Download aria-hidden />
            Export CSV
          </Button>
          <Button variant="ghost" size="sm">
            See all
            <ArrowRight aria-hidden />
          </Button>
          <Button variant="destructive" size="sm">
            <Trash2 aria-hidden />
            Delete
          </Button>
        </Specimen>
        <Specimen name='size="icon"' note="needs an aria-label" className="items-center">
          <Button size="icon" aria-label="Add">
            <Plus aria-hidden />
          </Button>
          <Button size="icon" variant="outline" aria-label="Settings">
            <Settings2 aria-hidden />
          </Button>
          <Button size="icon" variant="ghost" aria-label="Star">
            <Star aria-hidden />
          </Button>
          <Button size="icon" variant="secondary" aria-label="Search">
            <Search aria-hidden />
          </Button>
        </Specimen>
        <Specimen name="asChild" note="a link drawn as a button">
          <Button asChild variant="outline">
            <a href="#buttons">Read the method</a>
          </Button>
        </Specimen>
      </Section>

      <Section
        id="badges"
        title="Badges"
        intro="tone is the design's set and wins over variant. The meaning tones carry their colour in a dot and an edge; the words stay in the page's ink so they read at 12px in both themes."
      >
        <Specimen name="Badge tone" className="items-center">
          {TONES.map((tone) => (
            <Badge key={tone} tone={tone}>
              {tone}
            </Badge>
          ))}
          <Badge tone="coral">
            <Star aria-hidden />
            Premium
          </Badge>
        </Specimen>
        <Specimen name="Badge variant" note="the original set, kept for its callers" className="items-center">
          {BADGE_VARIANTS.map((variant) => (
            <Badge key={variant} variant={variant}>
              {variant}
            </Badge>
          ))}
        </Specimen>
      </Section>

      <Section
        id="fields"
        title="Fields"
        intro="Field wires the label, the hint or error and aria-describedby to the control it wraps."
      >
        <Specimen name="Field + Input" className="grid max-w-3xl gap-6 sm:grid-cols-2">
          <Field label="Email" hint="We only email you about your alerts.">
            <Input type="email" placeholder="you@example.com" autoComplete="email" />
          </Field>
          <Field label="Stock code" error="No ASX stock has the code ZZZ.">
            <Input defaultValue="ZZZ" />
          </Field>
          <Field label="Threshold (%)">
            <Input type="number" defaultValue="5" />
          </Field>
          <Field label="Disabled">
            <Input disabled defaultValue="Not editable" />
          </Field>
        </Specimen>
        <Specimen name="Textarea" className="max-w-3xl">
          <Field label="Note" hint="Plain text, up to 500 characters." className="w-full">
            <Textarea placeholder="Why are you watching this stock?" />
          </Field>
        </Specimen>
        <Specimen name="Select" className="max-w-3xl">
          <div className="flex w-60 flex-col gap-1.5">
            <Label htmlFor="ds-select-sector">Sector</Label>
            <Select defaultValue="materials">
              <SelectTrigger id="ds-select-sector">
                <SelectValue placeholder="Choose a sector" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="materials">Materials</SelectItem>
                <SelectItem value="financials">Financials</SelectItem>
                <SelectItem value="energy">Energy</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex w-60 flex-col gap-1.5">
            <Label htmlFor="ds-select-empty">Period</Label>
            <Select>
              <SelectTrigger id="ds-select-empty">
                <SelectValue placeholder="Choose a period" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="3m">3 months</SelectItem>
                <SelectItem value="1y">1 year</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex w-60 flex-col gap-1.5">
            <Label htmlFor="ds-select-disabled">Disabled</Label>
            <Select disabled>
              <SelectTrigger id="ds-select-disabled">
                <SelectValue placeholder="Not available" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="x">x</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </Specimen>
        <Specimen name="Checkbox and Switch" className="items-center gap-8">
          <div className="flex items-center gap-2">
            <Checkbox id="ds-check-a" />
            <Label htmlFor="ds-check-a">Unchecked</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ds-check-b" defaultChecked />
            <Label htmlFor="ds-check-b">Checked</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ds-check-c" disabled />
            <Label htmlFor="ds-check-c">Disabled</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="ds-switch-a" />
            <Label htmlFor="ds-switch-a">Email me</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="ds-switch-b" defaultChecked />
            <Label htmlFor="ds-switch-b">Weekly digest</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="ds-switch-c" disabled />
            <Label htmlFor="ds-switch-c">Disabled</Label>
          </div>
        </Specimen>
        <Specimen name="SearchField" note="a GET form to /search; works with JavaScript off" className="grid max-w-3xl gap-4">
          <SearchField />
          <SearchField size="lg" label="Search ASX stocks, large" />
        </Specimen>
      </Section>

      <Section
        id="choosers"
        title="Range, segmented and tabs"
        intro="RangePicker and Segmented are radio groups: one tab stop, arrow keys move the choice, Home and End jump. RangeLinks is the same look when each option is a page."
      >
        <Specimen name="RangePicker" note='size="sm" (the default) and size="md"' className="items-center">
          <RangePicker items={PERIODS} defaultValue="6m" />
          <RangePicker items={PERIODS} defaultValue="1y" size="md" label="Time range, medium" />
        </Specimen>
        <Specimen name="Segmented" className="items-center">
          <Segmented items={VIEWS} defaultValue="change" />
          <Segmented items={VIEWS} defaultValue="level" size="md" label="View, medium" />
        </Specimen>
        <Specimen name="RangeLinks" note="a nav of links, aria-current on the page shown">
          <RangeLinks
            label="Period"
            items={PERIODS.map((p) => ({
              label: p.label,
              href: `/design-system/controls?period=${p.value}`,
              current: p.value === "3m",
            }))}
          />
        </Specimen>
        <Specimen name="Toggle and ToggleGroup" className="items-center">
          <Toggle aria-label="Show volume">Volume</Toggle>
          <Toggle aria-label="Show events" defaultPressed>
            Events
          </Toggle>
          <Toggle variant="outline" aria-label="Log scale">
            Log
          </Toggle>
          <ToggleGroup type="single" defaultValue="abs" aria-label="Scale">
            <ToggleGroupItem value="abs">Absolute</ToggleGroupItem>
            <ToggleGroupItem value="pct">% change</ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup type="single" size="sm" defaultValue="3m" aria-label="Window">
            <ToggleGroupItem value="3m" className="font-mono">3M</ToggleGroupItem>
            <ToggleGroupItem value="6m" className="font-mono">6M</ToggleGroupItem>
            <ToggleGroupItem value="1y" className="font-mono">1Y</ToggleGroupItem>
          </ToggleGroup>
        </Specimen>
        <Specimen name="Tabs" note="the active tab is a 2px ink underline, never a fill" className="block">
          <Tabs defaultValue="overview" className="w-full max-w-3xl">
            <TabsList aria-label="Sections">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="short-interest">Short interest</TabsTrigger>
              <TabsTrigger value="financials">Financials</TabsTrigger>
              <TabsTrigger value="news">News</TabsTrigger>
              <TabsTrigger value="community" disabled>
                Community
              </TabsTrigger>
            </TabsList>
            <TabsContent value="overview" className="text-sm text-muted-foreground">
              The overview panel.
            </TabsContent>
            <TabsContent value="short-interest" className="text-sm text-muted-foreground">
              The short interest panel.
            </TabsContent>
            <TabsContent value="financials" className="text-sm text-muted-foreground">
              The financials panel.
            </TabsContent>
            <TabsContent value="news" className="text-sm text-muted-foreground">
              The news panel.
            </TabsContent>
          </Tabs>
        </Specimen>
      </Section>
    </>
  );
}
