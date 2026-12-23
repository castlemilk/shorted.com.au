import {
  ArrowUpRight,
  BookOpen,
  ChartPie,
  CircleAlert,
  Database,
  Info as InfoIcon,
  Layers,
  ScrollText,
  Search,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "~/@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/@/components/ui/alert-dialog";
import { Button } from "~/@/components/ui/button";
import { CalloutBand } from "~/@/components/ui/callout-band";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "~/@/components/ui/card";
import { ChartCard } from "~/@/components/ui/chart-card";
import { Delta } from "~/@/components/ui/delta";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/@/components/ui/dialog";
import { Disclosure } from "~/@/components/ui/disclosure";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "~/@/components/ui/dropdown-menu";
import { EmptyState } from "~/@/components/ui/empty-state";
import { FeatureCard } from "~/@/components/ui/feature-card";
import { FigureStrip } from "~/@/components/ui/figure-strip";
import { IconTile } from "~/@/components/ui/icon-tile";
import Info from "~/@/components/ui/info";
import { Kicker } from "~/@/components/ui/kicker";
import { PageHeader } from "~/@/components/ui/page-header";
import { Popover, PopoverContent, PopoverTrigger } from "~/@/components/ui/popover";
import { Progress } from "~/@/components/ui/progress";
import { ReadingLayout } from "~/@/components/ui/reading-layout";
import { RowList } from "~/@/components/ui/row-list";
import { Separator } from "~/@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "~/@/components/ui/sheet";
import { SideCard } from "~/@/components/ui/side-card";
import { Skeleton } from "~/@/components/ui/skeleton";
import { Sparkline } from "~/@/components/ui/sparkline";
import { StatCard } from "~/@/components/ui/stat-card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "~/@/components/ui/tooltip";
import { Section, Specimen } from "../showcase";

/*
 * Every figure below is a specimen, not a market claim: the page is noindex
 * and the numbers only show how each surface sets a figure, a unit and a
 * change. A missing figure is drawn as "n/a" to show that state.
 */

const TREND = [11.2, 11.6, 11.4, 12.1, 12.8, 12.6, 13.4, 13.9, 14.2, 14.9];
const FALLING = [9.8, 9.6, 9.9, 9.1, 8.7, 8.8, 8.2, 7.9, 7.6, 7.4];

const TABLE_ROWS = [
  { rank: 1, code: "AAA", name: "Specimen Resources", si: "16.95%", change: 0.1 },
  { rank: 2, code: "BBB", name: "Example Rare Earths", si: "16.90%", change: 6.7 },
  { rank: 3, code: "CCC", name: "Sample Systems", si: "15.24%", change: -0.7 },
  { rank: 4, code: "DDD", name: "Placeholder Global", si: "15.20%", change: null },
] as const;

export function SurfacesSection() {
  return (
    <>
      <Section
        id="cards"
        title="Cards"
        intro="A raised surface on a hairline with a soft top edge. The card root has no padding: its header, content and footer each carry the 24px inset."
      >
        <Specimen name="Card" note="ui/card: Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter">
          <Card className="w-full max-w-sm">
            <CardHeader>
              <CardTitle>Short interest</CardTitle>
              <CardDescription>The share of issued capital reported short to ASIC.</CardDescription>
            </CardHeader>
            <CardContent className="text-sm">
              Positions are published four business days after the trade date.
            </CardContent>
            <CardFooter className="gap-3">
              <Button size="sm">Open</Button>
              <Button size="sm" variant="ghost">
                Later
              </Button>
            </CardFooter>
          </Card>
          <Card className="w-full max-w-sm p-6 text-sm">
            A card without the parts sets its own padding (<code className="font-mono">p-6</code>).
          </Card>
        </Specimen>

        <Specimen name="StatCard" note="ui/stat-card: one key figure; emphasis, link and n/a states">
          <div className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Short interest"
              icon={ChartPie}
              value="14.92"
              unit="%"
              delta={<Delta value={4.31} window="4 wks" />}
              spark={<Sparkline data={TREND} label="Specimen short interest, 10 weeks" width={88} height={32} tone="trend" />}
              caption="Specimen figure, 11 Dec"
            />
            <StatCard
              label="Most shorted"
              value="16.95"
              unit="%"
              emphasis
              delta={<Delta value={-0.7} window="3M" />}
              spark={<Sparkline data={FALLING} label="Specimen falling short interest" width={88} height={32} tone="trend" />}
            />
            <StatCard
              label="Positions reported"
              value="791"
              unit=""
              href="/design-system/surfaces#cards"
              caption="A link: the whole card is the target"
            />
            <StatCard label="Days to cover" value={null} caption="The source did not supply this figure" />
          </div>
        </Specimen>

        <Specimen name="FigureStrip" note="ui/figure-strip: figures split by hairlines; wraps under 168px a figure">
          <FigureStrip
            className="w-full"
            items={[
              { label: "Most shorted", value: "16.95", unit: "%", sub: "Specimen Resources" },
              { label: "Stocks above 10%", value: "18", sub: "Of the 100 most shorted" },
              { label: "Positions reported", value: "791", sub: "A link", href: "/design-system/surfaces#cards" },
              { label: "Largest 1 month rise", value: "+4.65", unit: "pp", sub: <Delta value={4.65} window="1M" /> },
              { label: "Days to cover", value: null, sub: "Not supplied" },
            ]}
          />
        </Specimen>

        <Specimen name="ChartCard" note="ui/chart-card: head with actions, body, footnote">
          <ChartCard
            className="w-full max-w-2xl"
            title="Short interest"
            subtitle="Specimen stock, last 10 weeks"
            actions={
              <Button size="sm" variant="outline">
                Share
              </Button>
            }
            footnote="Source: ASIC short position reports. Specimen data."
          >
            <Sparkline data={TREND} label="Specimen short interest, 10 weeks" width={320} height={140} tone="coral" markers />
          </ChartCard>
        </Specimen>

        <Specimen name="SideCard" note="ui/side-card: a small titled card for a side rail">
          <SideCard title="How the data works" icon={Database} className="w-full max-w-xs">
            <p className="text-muted-foreground">
              ASIC publishes aggregated short positions each business day, four days after the trade.
            </p>
          </SideCard>
          <SideCard title="Without an icon" className="w-full max-w-xs">
            <p className="text-muted-foreground">The title stands alone.</p>
          </SideCard>
        </Specimen>

        <Specimen name="FeatureCard" note="ui/feature-card: media is a slot; reverse puts it on the right">
          <FeatureCard
            className="w-full"
            kicker="Report"
            title="The week in short selling"
            href="/design-system/surfaces#cards"
            cta="Read the report"
            meta="Specimen, 11 Dec 2026"
            media={
              <div className="grid h-full min-h-[220px] place-items-center">
                <IconTile icon={ScrollText} size="lg" tone="coral" />
              </div>
            }
          >
            Which stocks drew the most new short positions, and which were covered.
          </FeatureCard>
          <FeatureCard
            className="w-full"
            reverse
            kicker="Without a link"
            title="A feature with no destination"
            media={
              <div className="grid h-full min-h-[220px] place-items-center">
                <IconTile icon={Layers} size="lg" tone="neutral" />
              </div>
            }
          >
            The title is plain text and no call to action is drawn.
          </FeatureCard>
        </Specimen>

        <Specimen name="IconTile" note="ui/icon-tile: sizes sm, md, lg; six tones">
          {(["coral", "neutral", "info", "gain", "loss", "warn"] as const).map((tone) => (
            <div key={tone} className="flex flex-col items-center gap-2">
              <div className="flex items-end gap-2">
                <IconTile icon={TrendingUp} size="sm" tone={tone} />
                <IconTile icon={TrendingUp} tone={tone} />
                <IconTile icon={TrendingUp} size="lg" tone={tone} label={`${tone} tile`} />
              </div>
              <span className="font-mono text-xs text-muted-foreground">{tone}</span>
            </div>
          ))}
        </Specimen>

        <Specimen name="EmptyState" note="ui/empty-state">
          <EmptyState
            className="w-full max-w-md"
            title="Your watchlist is empty"
            body="Add a stock and its short interest shows here each morning."
            action={<Button>Find a stock</Button>}
          />
          <EmptyState className="w-full max-w-md" icon={Search} title="No stocks match" body="Try a ticker or part of a company name." />
        </Specimen>
      </Section>

      <Section id="page" title="Page layout" intro="The head of a page, a kicker, a closing band, link rows and the reading column.">
        <Specimen name="Kicker" note="ui/kicker: the lead-in above a headline">
          <Kicker>Shorting the ASX</Kicker>
          <Kicker as="span">As a span</Kicker>
        </Specimen>

        <Specimen name="PageHeader" note="ui/page-header: crumbs, kicker, title with actions, lead">
          <PageHeader
            className="w-full"
            crumbs={[{ label: "Home", href: "/" }, { label: "Design system", href: "/design-system" }, { label: "Surfaces" }]}
            kicker="Short interest"
            title="Australia's most shorted stocks"
            lead="Track short selling on the ASX with official ASIC data, updated every trading day on a four day delay."
          >
            <Button variant="outline">Download CSV</Button>
            <Button>Set an alert</Button>
          </PageHeader>
        </Specimen>

        <Specimen name="PageHeader with media" note="a picture at the right from lg; under the text below it">
          <PageHeader
            className="w-full"
            kicker="Reports"
            title="Weekly reports"
            lead="A short read every Monday on what moved."
            media={
              <div className="grid h-full place-items-center">
                <IconTile icon={BookOpen} size="lg" tone="coral" />
              </div>
            }
          />
        </Specimen>

        <Specimen name="CalloutBand" note="ui/callout-band: closes a page">
          <CalloutBand className="w-full" kicker="Why it matters" title="Short interest is a signal, not a verdict">
            <p>
              A high figure says many investors expect the price to fall. It does not say they are
              right, and a crowded short can rise sharply when they buy back.
            </p>
          </CalloutBand>
        </Specimen>

        <Specimen name="RowList" note="ui/row-list: link rows in one card; external rows open a new tab">
          <RowList
            className="w-full"
            label="Specimen reading list"
            rows={[
              {
                title: "What short interest is, and what it is not",
                href: "/design-system/surfaces#page",
                meta: "Learn, 6 min read",
                lead: <span className="font-mono text-xs text-muted-foreground">11 Dec 2026</span>,
                trail: <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />,
              },
              {
                title: "ASIC short position reports",
                href: "https://asic.gov.au/regulatory-resources/markets/short-selling/short-position-reports-table/",
                meta: "The source, on asic.gov.au",
                lead: <span className="font-mono text-xs text-muted-foreground">Source</span>,
                external: true,
              },
              { title: "A row with no lead or trail", href: "/design-system/surfaces#page" },
            ]}
          />
        </Specimen>

        <Specimen name="ReadingLayout" note="ui/reading-layout: a 720px column, a 300px rail that sticks from lg">
          <ReadingLayout
            className="w-full rounded-xl border border-dashed border-border-strong p-4"
            aside={
              <SideCard title="On this page" icon={InfoIcon}>
                <p className="text-muted-foreground">The rail sticks 96px from the top while the column scrolls.</p>
              </SideCard>
            }
          >
            <p className="text-base leading-7">
              The reading column holds long text at a comfortable measure. Headings, figures and
              pull quotes sit inside it; wide charts can break out with their own container.
            </p>
            <p className="text-base leading-7 text-muted-foreground">
              Below the lg breakpoint the rail follows the column at the same measure.
            </p>
          </ReadingLayout>
        </Specimen>
      </Section>

      <Section id="notices" title="Notices" intro="Banners with a single left rule in the tone's colour, the MDX info callout, and disclosures.">
        <Specimen name="Alert" note="ui/alert: info (default), warn, coral, destructive" className="grid w-full max-w-2xl">
          <Alert>
            <InfoIcon />
            <AlertTitle>Published on a delay</AlertTitle>
            <AlertDescription>ASIC publishes short positions four business days after the trade date.</AlertDescription>
          </Alert>
          <Alert variant="warn">
            <TriangleAlert />
            <AlertTitle>Data is late</AlertTitle>
            <AlertDescription>Today&apos;s report has not arrived yet. The figures below are from the previous day.</AlertDescription>
          </Alert>
          <Alert variant="coral">
            <ChartPie />
            <AlertTitle>New: alerts</AlertTitle>
            <AlertDescription>Get an email when a stock you follow crosses a short interest level.</AlertDescription>
          </Alert>
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Could not load the chart</AlertTitle>
            <AlertDescription>Try again in a moment.</AlertDescription>
          </Alert>
          <Alert>
            <AlertDescription>Without an icon or a title.</AlertDescription>
          </Alert>
        </Specimen>

        <Specimen name="Info" note="ui/info: the MDX callout" className="block w-full max-w-2xl">
          <Info title="A note on the data">
            <p>Short positions are reported by sellers, aggregated by ASIC and published with a delay.</p>
          </Info>
        </Specimen>

        <Specimen name="Disclosure" note="ui/disclosure: native details, server rendered; meta at the right" className="block w-full max-w-3xl">
          <div>
            <Disclosure title="Where the data comes from" meta="ASIC, daily" defaultOpen>
              ASIC publishes the aggregated short positions reported to it each business day.
            </Disclosure>
            <Disclosure title="What the position date means" hint="T+4">
              The date the positions were held, not the date they were published.
            </Disclosure>
            <Disclosure title="The full ranking" meta="100 stocks, 11 Dec 2026">
              <p>Rows of any content sit in the body.</p>
            </Disclosure>
          </div>
        </Specimen>
      </Section>

      <Section id="tables" title="Tables" intro="Label-style heads, quiet hairline rows, figures right aligned in tabular digits.">
        <Specimen name="Table" note="ui/table: numeric heads and cells" className="block w-full">
          <Card>
            <Table>
              <TableCaption>Specimen rows. Change is over three months, in percentage points.</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">#</TableHead>
                  <TableHead>Stock</TableHead>
                  <TableHead numeric>Short</TableHead>
                  <TableHead numeric>Change 3M</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {TABLE_ROWS.map((row) => (
                  <TableRow key={row.code}>
                    <TableCell className="tabular-nums text-muted-foreground">{row.rank}</TableCell>
                    <TableCell>
                      <span className="font-mono text-label font-semibold">{row.code}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{row.name}</span>
                    </TableCell>
                    <TableCell numeric>{row.si}</TableCell>
                    <TableCell numeric>
                      <Delta value={row.change} decimals={1} reason="No figure three months ago" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Specimen>
        <Specimen name="Table, compact" note={'density="compact"'} className="block w-full max-w-xl">
          <Card>
            <Table density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead>Stock</TableHead>
                  <TableHead numeric>Short</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {TABLE_ROWS.slice(0, 3).map((row) => (
                  <TableRow key={row.code}>
                    <TableCell className="font-mono text-label font-semibold">{row.code}</TableCell>
                    <TableCell numeric>{row.si}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Specimen>
      </Section>

      <Section id="overlays" title="Overlays" intro="Dialogs, sheets, popovers, menus and tooltips share one surface: the popover fill, a hairline, a 12 to 16px corner and the pop shadow. Open each to see it.">
        <Specimen name="Dialog, AlertDialog, Sheet" note="ui/dialog, ui/alert-dialog, ui/sheet">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Share this chart</DialogTitle>
                <DialogDescription>Copy a link or embed the chart on your own site.</DialogDescription>
              </DialogHeader>
              <p className="text-sm">The body of the dialog.</p>
              <DialogFooter>
                <Button variant="ghost">Cancel</Button>
                <Button>Copy link</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline">Open alert dialog</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this alert?</AlertDialogTitle>
                <AlertDialogDescription>You will stop getting email for this stock.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep it</AlertDialogCancel>
                <AlertDialogAction>Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline">Open sheet</Button>
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Filters</SheetTitle>
                <SheetDescription>Narrow the list by industry and size.</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>
        </Specimen>

        <Specimen name="Popover, DropdownMenu, Tooltip" note="ui/popover, ui/dropdown-menu, ui/tooltip">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline">Open popover</Button>
            </PopoverTrigger>
            <PopoverContent className="text-sm">
              <p className="font-medium">Days to cover</p>
              <p className="mt-1 text-muted-foreground">Short positions divided by average daily volume.</p>
            </PopoverContent>
          </Popover>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">Open menu</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Chart</DropdownMenuLabel>
              <DropdownMenuItem>
                <TrendingUp />
                Short interest
                <DropdownMenuShortcut>S</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem>Price</DropdownMenuItem>
              <DropdownMenuItem disabled>Volume (soon)</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem checked>Show markers</DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline">Hover for tooltip</Button>
              </TooltipTrigger>
              <TooltipContent side="top">Reported four business days after the trade</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </Specimen>
      </Section>

      <Section id="loading" title="Loading and structure" intro="Skeletons, progress, separators.">
        <Specimen name="Skeleton" note="ui/skeleton: the pending sweep; a slow breath under reduced motion" className="grid w-full max-w-md gap-3">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Card className="space-y-3 p-6">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-24 w-full" />
          </Card>
        </Specimen>
        <Specimen name="Progress" note="ui/progress" className="grid w-full max-w-md gap-3">
          <Progress value={32} aria-label="Specimen progress, 32%" />
          <Progress value={80} aria-label="Specimen progress, 80%" />
        </Specimen>
        <Specimen name="Separator" note="ui/separator" className="w-full max-w-md">
          <div className="w-full text-sm">
            <p>Above</p>
            <Separator className="my-3" />
            <div className="flex h-5 items-center gap-3">
              <span>Left</span>
              <Separator orientation="vertical" />
              <span>Right</span>
            </div>
          </div>
        </Specimen>
      </Section>
    </>
  );
}
