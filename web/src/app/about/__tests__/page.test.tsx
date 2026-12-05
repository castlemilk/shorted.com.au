import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Page from "../page";
import { getTopPageData, type TopPageData } from "../../actions/top/getTopPageData";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import AboutClient from "../about-client";
import { CompanySection } from "../company-section";
import { type AboutPageStatistics } from "~/lib/statistics";

// Mock next/link
jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

// Mock UI components
jest.mock("~/@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    className,
    size,
    variant,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    className?: string;
    size?: string;
    variant?: string;
  }) => (
    <button onClick={onClick} className={className} data-size={size} data-variant={variant}>
      {children}
    </button>
  ),
}));

// Mock marketing components
jest.mock("~/@/components/marketing/finance-grid-background", () => ({
  FinanceGridBackground: ({ className }: { className?: string }) => (
    <div data-testid="finance-grid-background" className={className}>
      Finance Grid Background
    </div>
  ),
}));

jest.mock("~/@/components/marketing/spotlight-card", () => ({
  SpotlightCard: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div data-testid="spotlight-card" className={className}>
      {children}
    </div>
  ),
}));

// Mock Lucide icons
jest.mock("lucide-react", () => ({
  Activity: () => <span data-testid="icon-activity" />,
  ChartColumn: () => <span data-testid="icon-barchart3" />,
  Bell: () => <span data-testid="icon-bell" />,
  BookOpen: () => <span data-testid="icon-book-open" />,
  Bot: () => <span data-testid="icon-bot" />,
  Building2: () => <span data-testid="icon-building2" />,
  ChevronRight: () => <span data-testid="icon-chevron-right" />,
  CodeXml: () => <span data-testid="icon-code2" />,
  Database: () => <span data-testid="icon-database" />,
  ExternalLink: () => <span data-testid="icon-external-link" />,
  FileText: () => <span data-testid="icon-filetext" />,
  Globe: () => <span data-testid="icon-globe" />,
  Key: () => <span data-testid="icon-key" />,
  ChartLine: () => <span data-testid="icon-linechart" />,
  Linkedin: () => <span data-testid="icon-linkedin" />,
  Lock: () => <span data-testid="icon-lock" />,
  Mail: () => <span data-testid="icon-mail" />,
  Newspaper: () => <span data-testid="icon-newspaper" />,
  Rocket: () => <span data-testid="icon-rocket" />,
  Search: () => <span data-testid="icon-search" />,
  Shield: () => <span data-testid="icon-shield" />,
  Sparkles: () => <span data-testid="icon-sparkles" />,
  TrendingDown: () => <span data-testid="icon-trending-down" />,
  User: () => <span data-testid="icon-user" />,
  Zap: () => <span data-testid="icon-zap" />,
}));

// Mock cn utility
jest.mock("~/@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

jest.mock("../../actions/top/getTopPageData", () => ({
  getTopPageData: jest.fn(),
}));

jest.mock("~/lib/statistics", () => ({
  getStatisticsWithCache: jest.fn(async () => ({
    data: { companyCount: 500, industryCount: 25, latestUpdateDate: null },
  })),
}));

const rankedResponse = (
  timeSeries: TopPageData["timeSeries"] = [
    ["LOT", "Lotus Resources", 16.9],
    ["LYC", "Lynas Rare Earths", 16.03],
    ["DRO", "DroneShield", 15.2],
  ].map(([code, name, value]) => ({
    productCode: String(code),
    name: String(name),
    latestShortPosition: Number(value),
    points: [{ timestamp: "2026-11-30T00:00:00Z", shortPosition: Number(value) }],
  })),
): TopPageData => ({
  timeSeries,
  movers: { biggestGainers: [], biggestLosers: [], mostVolatile: [] },
  stockListItems: [],
  lastUpdated: "2026-12-05T00:00:00Z",
  period: "3m",
});

describe("About Page", () => {
  const mockStatistics: AboutPageStatistics = {
    companyCount: 500,
    industryCount: 25,
    latestUpdateDate: new Date("2024-01-15"),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Hero Section", () => {
    it("renders the hero section with main headline", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Decode Market")).toBeInTheDocument();
      expect(screen.getByText("Sentiment")).toBeInTheDocument();
    });

    it("renders the ASX Short Position Intelligence badge", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("ASX Short Position Intelligence")).toBeInTheDocument();
    });

    it("renders the description text", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(
        screen.getByText(/Track short positions across the ASX with data sourced directly from ASIC/i)
      ).toBeInTheDocument();
    });

    it("renders the CTA buttons", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Explore Short Positions")).toBeInTheDocument();
      expect(screen.getByText("Search Stocks")).toBeInTheDocument();
    });

    it("renders statistics from props", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      // Company count
      expect(screen.getByText("500+")).toBeInTheDocument();
      expect(screen.getByText("Companies Tracked")).toBeInTheDocument();

      // Industry count
      expect(screen.getByText("25+")).toBeInTheDocument();
      expect(screen.getByText("Industries Covered")).toBeInTheDocument();

      // Daily updates
      expect(screen.getAllByText("Daily").length).toBeGreaterThan(0);
    });
  });

  describe("Company & Founder Section", () => {
    it("is slotted in by AboutClient", () => {
      render(
        <AboutClient
          initialStatistics={mockStatistics}
          companySection={<div data-testid="company-slot" />}
        />
      );

      expect(screen.getByTestId("company-slot")).toBeInTheDocument();
    });

    it("names the founder and links to his public profiles", () => {
      render(<CompanySection />);

      expect(screen.getByRole("heading", { name: "Ben Ebsworth" })).toBeInTheDocument();
      expect(screen.getByAltText(/Ben Ebsworth, founder of Shorted/i)).toHaveAttribute(
        "src",
        "/assets/blog/authors/ben-ebsworth-avatar.jpg"
      );

      expect(screen.getByRole("link", { name: /benebsworth\.com/i })).toHaveAttribute(
        "href",
        "https://benebsworth.com"
      );
      expect(screen.getByRole("link", { name: /LinkedIn/i })).toHaveAttribute(
        "href",
        "https://www.linkedin.com/in/ben-ebsworth/"
      );
      expect(screen.getByRole("link", { name: /^X \(@sycli\)/ })).toHaveAttribute(
        "href",
        "https://x.com/sycli"
      );
      expect(screen.getByRole("link", { name: /^Blog/ })).toHaveAttribute(
        "href",
        "https://benebsworth.com/blog/"
      );
      expect(screen.getByRole("link", { name: /Author profile/i })).toHaveAttribute(
        "href",
        "/authors/ben-ebsworth"
      );
    });

    it("states the company facts and business model", () => {
      render(<CompanySection />);

      expect(screen.getByText("Who's Behind Shorted")).toBeInTheDocument();
      expect(screen.getByText("Business model")).toBeInTheDocument();
      expect(screen.getByText("Online, worldwide")).toBeInTheDocument();
      expect(screen.getByText("How Shorted Makes Money")).toBeInTheDocument();
      expect(screen.getByText("$4/mo")).toBeInTheDocument();
      expect(screen.getByText("$20/mo")).toBeInTheDocument();
    });
  });

  describe("Value Proposition Section", () => {
    it("renders the value proposition heading", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Why Short Position Data Matters")).toBeInTheDocument();
    });

    it("renders the three value cards", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Sentiment Indicator")).toBeInTheDocument();
      expect(screen.getByText("ASIC-Sourced Data")).toBeInTheDocument();
      expect(screen.getByText("Daily Tracking")).toBeInTheDocument();
    });
  });

  describe("Industry Intelligence Section", () => {
    it("promotes the industry intelligence story with canonical route links", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(
        screen.getByRole("heading", {
          name: "Industry Intelligence connects sectors to stocks",
        })
      ).toBeInTheDocument();
      expect(screen.getByText("Industry crowding")).toBeInTheDocument();
      expect(screen.getByText("Ranked companies")).toBeInTheDocument();
      expect(screen.getByText("Alert monitors")).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: /Open Industry Intelligence/i })
      ).toHaveAttribute("href", "/industry-intelligence");
      expect(screen.getByRole("link", { name: /Compare top shorts/i })).toHaveAttribute(
        "href",
        "/top"
      );
    });
  });

  describe("Features Section", () => {
    it("renders the features section heading", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Powerful Analysis Tools")).toBeInTheDocument();
    });

    it("renders all feature cards", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Historical Charts")).toBeInTheDocument();
      expect(screen.getByText("Industry Heatmaps")).toBeInTheDocument();
      expect(screen.getByText("Smart Search")).toBeInTheDocument();
      expect(screen.getByText("Position Alerts")).toBeInTheDocument();
      expect(screen.getByText("Comprehensive Data")).toBeInTheDocument();
      expect(screen.getByText("Fast Performance")).toBeInTheDocument();
      expect(screen.getByText("Secure Platform")).toBeInTheDocument();
      expect(screen.getByText("Live Updates")).toBeInTheDocument();
    });
  });

  describe("Data Trust Section", () => {
    it("renders the data trust section heading", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Data You Can Trust")).toBeInTheDocument();
    });

    it("renders trust metrics", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      // Verifiable facts only — no fabricated accuracy/uptime percentages
      expect(screen.getByText("Data Source")).toBeInTheDocument();
      expect(screen.getAllByText("ASIC").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("Since 2010")).toBeInTheDocument();
      expect(screen.getByText("Historical Data")).toBeInTheDocument();
      expect(screen.getByText("Reporting Lag")).toBeInTheDocument();
      expect(screen.getByText("T+4 days")).toBeInTheDocument();
    });

    it("renders ASIC data pipeline explanation", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Regulatory-Grade Data Pipeline")).toBeInTheDocument();
      expect(
        screen.getByText(/Short positions of 0.01% of issued capital or \$100,000 \(whichever is less\) must be reported to ASIC/i)
      ).toBeInTheDocument();
    });
  });

  describe("CTA Section", () => {
    it("renders the final CTA section", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByText("Start with the industry story")).toBeInTheDocument();
    });

    it("renders CTA buttons", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByRole("link", { name: /Open Industry Intelligence/i })).toHaveAttribute(
        "href",
        "/industry-intelligence"
      );
      expect(screen.getByText("View Top Shorts")).toBeInTheDocument();
      expect(screen.getByText("Search All Stocks")).toBeInTheDocument();
    });

    it("renders the free to use message", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(
        screen.getByText(/Public short-interest data remains free to browse/i)
      ).toBeInTheDocument();
    });
  });

  describe("Background Components", () => {
    it("renders the finance grid background", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      expect(screen.getByTestId("finance-grid-background")).toBeInTheDocument();
    });

    it("serves the dated real rankings in the About HTML before scripts run", async () => {
      jest.mocked(getTopPageData).mockResolvedValueOnce(rankedResponse());
      const view = await Page();
      const html = renderToStaticMarkup(view);
      expect(html).toContain("Positions as of 30 Nov 2026");
      expect(html).toContain("16.90%");
      expect(html).toContain("16.03%");
      expect(html).toContain("15.20%");
      expect(html).not.toMatch(/18\.2%|Short Interest Index|Positions as of 5 Dec/);
      render(view);
      expect(screen.getByRole("link", { name: /LOT Lotus Resources/ })).toHaveAttribute("href", "/shorts/LOT");
      expect(screen.getByRole("link", { name: "View full rankings" })).toHaveAttribute("href", "/top");
      expect(getTopPageData).toHaveBeenCalledTimes(1);
    });

    it.each(["missing", "stale row", "inconsistent value", "invalid date", "API error"] as const)(
      "keeps the ranking link without publishing figures for %s",
      async (failure) => {
        const result = rankedResponse();
        const row = result.timeSeries[1]!;
        if (failure === "missing") result.timeSeries = [];
        if (failure === "stale row") row.points[0]!.timestamp = "2026-11-27T00:00:00Z";
        if (failure === "invalid date") row.points[0]!.timestamp = "not dated";
        if (failure === "inconsistent value") row.latestShortPosition = 1;
        if (failure === "API error") {
          jest.mocked(getTopPageData).mockRejectedValueOnce(new Error("unavailable"));
        } else {
          jest.mocked(getTopPageData).mockResolvedValueOnce(result);
        }
        const html = renderToStaticMarkup(await Page());
        expect(html).toContain("View full rankings");
        expect(html).not.toMatch(/Positions as of|16\.90%|18\.2%/);
      },
    );

    it("falls back if the rankings fetch hangs", async () => {
      jest.useFakeTimers();
      try {
        jest.mocked(getTopPageData).mockReturnValueOnce(new Promise(() => {}));
        const result = Page();
        await jest.advanceTimersByTimeAsync(4000);
        const html = renderToStaticMarkup(await result);
        expect(html).toContain("View full rankings");
        expect(html).not.toContain("Positions as of");
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("Navigation Links", () => {
    it("renders links to the home page", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      const homeLinks = screen.getAllByRole("link", { name: /Explore Short Positions|View Top Shorts/i });
      expect(homeLinks.length).toBeGreaterThan(0);

      // Check that product CTAs point to the canonical top-shorts page
      homeLinks.forEach((link) => {
        expect(link).toHaveAttribute("href", "/top");
      });
    });

    it("renders links to the stocks page", () => {
      render(<AboutClient initialStatistics={mockStatistics} />);

      const stocksLinks = screen.getAllByRole("link", { name: /Search Stocks|Search All Stocks/i });
      expect(stocksLinks.length).toBeGreaterThan(0);

      // Check that links point to stocks page
      stocksLinks.forEach((link) => {
        expect(link).toHaveAttribute("href", "/stocks");
      });
    });
  });

  describe("Responsive Layout", () => {
    it("renders with proper section structure", () => {
      const { container } = render(
        <AboutClient initialStatistics={mockStatistics} companySection={<CompanySection />} />
      );

      // Check for 9 sections (hero, company, value prop, industry intelligence, features, data trust, timeline, usage policy, cta)
      const sections = container.querySelectorAll("section");
      expect(sections.length).toBe(9);
    });

    it("renders container with proper classes", () => {
      const { container } = render(<AboutClient initialStatistics={mockStatistics} />);

      // Check for container class
      const containers = container.querySelectorAll(".container");
      expect(containers.length).toBeGreaterThan(0);
    });
  });

  describe("Fallback Statistics", () => {
    it("renders with zero statistics gracefully", () => {
      const zeroStats: AboutPageStatistics = {
        companyCount: 0,
        industryCount: 0,
        latestUpdateDate: null,
      };

      render(<AboutClient initialStatistics={zeroStats} />);

      // Should still render the page structure
      expect(screen.getByText("Decode Market")).toBeInTheDocument();
      
      // Multiple "0+" values exist for company and industry counts
      const zeroValues = screen.getAllByText("0+");
      expect(zeroValues.length).toBeGreaterThan(0);
    });

    it("renders with large statistics numbers", () => {
      const largeStats: AboutPageStatistics = {
        companyCount: 1500,
        industryCount: 50,
        latestUpdateDate: new Date(),
      };

      render(<AboutClient initialStatistics={largeStats} />);

      // Should format large numbers with locale string
      expect(screen.getByText("1,500+")).toBeInTheDocument();
      expect(screen.getByText("50+")).toBeInTheDocument();
    });
  });
});
