import "@testing-library/jest-dom";
import { TextEncoder, TextDecoder } from "util";

// Polyfill TextEncoder/TextDecoder for Node.js environment
if (typeof globalThis.TextEncoder === "undefined") {
  globalThis.TextEncoder = TextEncoder;
}
if (typeof globalThis.TextDecoder === "undefined") {
  // @ts-expect-error - TextDecoder type on Node differs from DOM lib
  globalThis.TextDecoder = TextDecoder;
}

// React 19's react-dom/server (browser build) and scheduler create a
// MessageChannel when they load, and jsdom does not provide one. Each message
// is delivered as a timer task. Node's worker_threads ports would keep the
// Jest process alive, because React never closes its channel. The timer is
// captured here, so a test's fake timers cannot stall delivery.
if (typeof globalThis.MessageChannel === "undefined") {
  const realSetTimeout = globalThis.setTimeout.bind(globalThis);
  globalThis.MessageChannel = class {
    port1: { onmessage: ((event: { data: unknown }) => void) | null } = {
      onmessage: null,
    };
    port2: { postMessage: (data: unknown) => void };

    constructor() {
      const port1 = this.port1;
      this.port2 = {
        postMessage: (data: unknown) => {
          realSetTimeout(() => port1.onmessage?.({ data }), 0);
        },
      };
    }
  } as unknown as typeof MessageChannel;
}

// Polyfill for Next.js Request/Response API
// @ts-expect-error - Polyfill for test environment
global.Request = class Request {
  url: string;
  method: string;
  headers: Map<string, string>;
  body: any;
  bodyUsed: boolean;

  constructor(url: string, init?: any) {
    this.url = url;
    this.method = init?.method || "GET";
    this.headers = new Map();
    this.body = init?.body;
    this.bodyUsed = false;
  }

  async json() {
    if (this.bodyUsed) throw new Error("Body already used");
    this.bodyUsed = true;
    return typeof this.body === "string" ? JSON.parse(this.body) : this.body;
  }

  async text() {
    if (this.bodyUsed) throw new Error("Body already used");
    this.bodyUsed = true;
    return typeof this.body === "string"
      ? this.body
      : JSON.stringify(this.body);
  }
};

// @ts-expect-error - Polyfill for test environment
global.Response = class Response {
  body: any;
  status: number;
  statusText: string;
  headers: Headers;
  ok: boolean;

  constructor(body?: any, init?: any) {
    this.body = body;
    this.status = init?.status || 200;
    this.statusText = init?.statusText || "OK";
    this.headers = new Headers(init?.headers);
    this.ok = this.status >= 200 && this.status < 300;
  }

  async json() {
    return typeof this.body === "string" ? JSON.parse(this.body) : this.body;
  }

  async text() {
    return typeof this.body === "string"
      ? this.body
      : JSON.stringify(this.body);
  }

  static json(data: any, init?: any) {
    return new Response(JSON.stringify(data), {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
    });
  }
};

// @ts-expect-error - Polyfill for test environment
global.Headers = class Headers {
  private map: Map<string, string>;
  // Set-Cookie is the one header kept as separate values (getSetCookie);
  // NextResponse's cookies write through append and read them back.
  private cookies: string[] = [];

  constructor(init?: any) {
    this.map = new Map();
    if (init) {
      if (init instanceof Headers) {
        this.map = new Map(init.map);
        this.cookies = [...init.cookies];
      } else if (typeof init === "object") {
        Object.entries(init).forEach(([key, value]) => {
          this.map.set(key.toLowerCase(), String(value));
        });
      }
    }
  }

  get(name: string): string | null {
    return this.map.get(name.toLowerCase()) ?? null;
  }

  set(name: string, value: string): void {
    this.map.set(name.toLowerCase(), value);
    if (name.toLowerCase() === "set-cookie") this.cookies = [value];
  }

  append(name: string, value: string): void {
    const key = name.toLowerCase();
    if (key === "set-cookie") this.cookies.push(value);
    const existing = this.map.get(key);
    this.map.set(key, existing === undefined ? value : `${existing}, ${value}`);
  }

  getSetCookie(): string[] {
    return [...this.cookies];
  }

  has(name: string): boolean {
    return this.map.has(name.toLowerCase());
  }

  delete(name: string): void {
    this.map.delete(name.toLowerCase());
    if (name.toLowerCase() === "set-cookie") this.cookies = [];
  }

  forEach(callback: (value: string, key: string) => void): void {
    this.map.forEach((value, key) => callback(value, key));
  }

  // Iteration is part of the real Headers contract and is load-bearing for
  // NextResponse.next({ request: { headers } }) — Next iterates the overridden
  // headers to build its x-middleware-request-* set. Without these the
  // middleware's first-party marker cannot be tested at all.
  entries(): IterableIterator<[string, string]> {
    return this.map.entries();
  }

  keys(): IterableIterator<string> {
    return this.map.keys();
  }

  values(): IterableIterator<string> {
    return this.map.values();
  }

  [Symbol.iterator](): IterableIterator<[string, string]> {
    return this.map.entries();
  }
};

// Mock class-variance-authority
jest.mock("class-variance-authority", () => ({
  cva: jest.fn((base, config) => {
    return jest.fn((props) => {
      // Return a string that includes base classes and variant classes
      let classes = base ?? "";
      if (props?.variants) {
        const { variant, size, className } = props ?? {};
        // Add variant classes
        if (variant && config?.variants?.variant?.[variant]) {
          classes += " " + config.variants.variant[variant];
        }
        // Add size classes
        if (size && config?.variants?.size?.[size]) {
          classes += " " + config.variants.size[size];
        }
        // Add custom classes
        if (className) {
          classes += " " + className;
        }
      }
      return classes.trim();
    });
  }),
  type: jest.fn(),
}));

// Mock React Server Components functions
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  cache: jest.fn((fn) => fn),
  experimental_taintUniqueValue: jest.fn(),
}));

// Mock Next.js modules
jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    forward: jest.fn(),
    refresh: jest.fn(),
    prefetch: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
  notFound: jest.fn(),
  redirect: jest.fn(),
}));

jest.mock("next/headers", () => ({
  headers: async () => new Map(),
  cookies: async () => ({
    get: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
  }),
}));

// Mock protobuf dependencies
jest.mock("@bufbuild/protobuf", () => ({
  Message: class MockMessage {
    constructor(data?: any) {
      Object.assign(this, data);
    }
    static fromJson(json: any) {
      return new MockMessage(json);
    }
    toJson() {
      return this;
    }
  },
  // toPlainMessage is no longer needed in v2 - responses are already plain
  fromPlainMessage: jest.fn((schema, data) => data || {}),
  fromJson: jest.fn((schema, data) => data || {}),
  create: jest.fn((schema, data) => data || {}),
}));

// Mock Connect RPC
jest.mock("@connectrpc/connect", () => ({
  createClient: jest.fn(() => ({
    getTopShorts: jest.fn(),
    getStock: jest.fn(),
    getStockData: jest.fn(),
    getStockDetails: jest.fn(),
    getIndustryTreeMap: jest.fn(),
  })),
  createPromiseClient: jest.fn(() => ({
    getTopShorts: jest.fn(),
    getStock: jest.fn(),
    getStockData: jest.fn(),
    getStockDetails: jest.fn(),
    getIndustryTreeMap: jest.fn(),
  })),
  Code: {
    Unknown: "UNKNOWN",
    InvalidArgument: "INVALID_ARGUMENT",
    NotFound: "NOT_FOUND",
  },
  ConnectError: class MockConnectError extends Error {
    code: string;
    constructor(message: string, code = "UNKNOWN") {
      super(message);
      this.code = code;
    }
  },
}));

jest.mock("@connectrpc/connect-web", () => ({
  createConnectTransport: jest.fn(() => ({})),
}));

// Mock NextAuth
jest.mock("next-auth", () => ({
  __esModule: true,
  default: jest.fn(() => ({
    handlers: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn(),
    auth: jest.fn(),
  })),
  getServerSession: jest.fn(),
}));

jest.mock("next-auth/providers/google", () => ({
  __esModule: true,
  default: jest.fn(() => ({
    id: "google",
    name: "Google",
    type: "oauth",
  })),
}));

jest.mock("next-auth/providers/credentials", () => ({
  __esModule: true,
  default: jest.fn(() => ({
    id: "credentials",
    name: "credentials",
    type: "credentials",
  })),
}));

// Mock Firebase adapter - handled via moduleNameMapper

// @/auth mock is handled via moduleNameMapper

// Mock Firebase admin
jest.mock("firebase-admin", () => ({
  __esModule: true,
  default: {
    credential: {
      cert: jest.fn(() => ({})),
    },
    apps: [],
    initializeApp: jest.fn(() => ({})),
  },
  credential: {
    cert: jest.fn(() => ({})),
  },
}));

// Mock Firebase admin/app
jest.mock("firebase-admin/app", () => ({
  __esModule: true,
  initializeApp: jest.fn(() => ({})),
  cert: jest.fn(() => ({})),
  getApps: jest.fn(() => [{}]),
}));

// Mock Firebase admin/auth
jest.mock("firebase-admin/auth", () => ({
  __esModule: true,
  getAuth: jest.fn(() => ({
    verifyIdToken: jest.fn(),
  })),
}));

// Mock Firebase admin/firestore
type FirestoreDocMock = {
  get: jest.Mock;
  set: jest.Mock;
  update: jest.Mock;
  delete: jest.Mock;
  collection: jest.Mock<FirestoreCollectionMock, []>;
};

type FirestoreCollectionMock = {
  doc: jest.Mock<FirestoreDocMock, []>;
  where: jest.Mock<FirestoreCollectionMock, []>;
  orderBy: jest.Mock<FirestoreCollectionMock, []>;
  limit: jest.Mock<FirestoreCollectionMock, []>;
  get: jest.Mock;
  add: jest.Mock;
};

const createFirestoreDocMock = (): FirestoreDocMock => ({
  get: jest.fn(),
  set: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  collection: jest.fn(() => createFirestoreCollectionMock()),
});

const createFirestoreCollectionMock = (): FirestoreCollectionMock => {
  const collection: FirestoreCollectionMock = {
    doc: jest.fn(() => createFirestoreDocMock()),
    where: jest.fn(() => collection),
    orderBy: jest.fn(() => collection),
    limit: jest.fn(() => collection),
    get: jest.fn(),
    add: jest.fn(),
  };

  return collection;
};

jest.mock("firebase-admin/firestore", () => ({
  __esModule: true,
  default: jest.fn(() => ({})),
  getFirestore: jest.fn(() => ({
    collection: jest.fn(() => createFirestoreCollectionMock()),
  })),
  FieldValue: {
    serverTimestamp: jest.fn(),
  },
}));

// Mock UI components
jest.mock("@/components/ui/button", () => ({
  __esModule: true,
  Button: jest.fn(({ children, onClick, className, ...props }) => {
    const React = require("react");
    return React.createElement(
      "button",
      {
        onClick,
        className,
        ...props,
      },
      children,
    );
  }),
  buttonVariants: jest.fn(),
}));

jest.mock("@/components/ui/card", () => {
  const React = require("react");
  const cn = (...classes: any[]) => classes.filter(Boolean).join(" ");
  return {
    __esModule: true,
    Card: React.forwardRef(({ children, className, ...props }: any, ref: any) =>
      React.createElement("div", { ref, className: cn(className), ...props }, children)
    ),
    CardHeader: React.forwardRef(({ children, className, ...props }: any, ref: any) =>
      React.createElement("div", { ref, className: cn(className), ...props }, children)
    ),
    CardTitle: React.forwardRef(({ children, className, ...props }: any, ref: any) =>
      React.createElement("h3", { ref, className: cn(className), ...props }, children)
    ),
    CardDescription: React.forwardRef(({ children, className, ...props }: any, ref: any) =>
      React.createElement("p", { ref, className: cn(className), ...props }, children)
    ),
    CardContent: React.forwardRef(({ children, className, ...props }: any, ref: any) =>
      React.createElement("div", { ref, className: cn(className), ...props }, children)
    ),
    CardFooter: React.forwardRef(({ children, className, ...props }: any, ref: any) =>
      React.createElement("div", { ref, className: cn(className), ...props }, children)
    ),
  };
});

jest.mock("@/components/ui/badge", () => {
  const React = require("react");
  return {
    __esModule: true,
    Badge: React.forwardRef(({ children, className, variant, tone, ...props }: any, ref: any) =>
      React.createElement("span", { ref, className, ...props }, children)
    ),
  };
});

// Mock Radix UI components
jest.mock("@radix-ui/react-slot", () => ({
  Slot: ({ children, ...props }: any) => {
    const React = require("react");
    return React.createElement("div", props, children);
  },
}));

jest.mock("@radix-ui/react-select", () => {
  const React = require("react");
  const MockComponent = React.forwardRef(({ children, ...props }: any, ref: any) =>
    React.createElement("div", { ref, ...props }, children)
  );
  MockComponent.displayName = "MockSelectComponent";
  
  const ScrollUpButton = React.forwardRef(({ children, ...props }: any, ref: any) =>
    React.createElement("div", { ref, ...props }, children)
  );
  ScrollUpButton.displayName = "SelectScrollUpButton";
  
  const ScrollDownButton = React.forwardRef(({ children, ...props }: any, ref: any) =>
    React.createElement("div", { ref, ...props }, children)
  );
  ScrollDownButton.displayName = "SelectScrollDownButton";
  
  const Label = React.forwardRef(({ children, ...props }: any, ref: any) =>
    React.createElement("label", { ref, ...props }, children)
  );
  Label.displayName = "SelectLabel";
  
  const Separator = React.forwardRef(({ children, ...props }: any, ref: any) =>
    React.createElement("hr", { ref, ...props }, children)
  );
  Separator.displayName = "SelectSeparator";
  
  return {
    Root: ({ children, ...props }: any) => React.createElement("div", props, children),
    Trigger: MockComponent,
    Value: MockComponent,
    Content: MockComponent,
    Item: MockComponent,
    Label,
    Separator,
    ScrollUpButton,
    ScrollDownButton,
  };
});

// Behavioral accordion mock: the real package breaks under the
// react-context/react-collection stubs below (createContextScope missing).
jest.mock("@radix-ui/react-accordion", () => {
  const React = require("react");
  const RootCtx = React.createContext({
    open: [] as string[],
    toggle: (_: string) => undefined,
  });
  const ItemCtx = React.createContext("");

  const Root = ({ children, type, defaultValue, ...props }: any) => {
    const [open, setOpen] = React.useState(
      defaultValue ?? (type === "multiple" ? [] : ""),
    );
    const toggle = (v: string) =>
      setOpen((prev: any) =>
        Array.isArray(prev)
          ? prev.includes(v)
            ? prev.filter((x: string) => x !== v)
            : [...prev, v]
          : prev === v
            ? ""
            : v,
      );
    delete props.collapsible;
    return React.createElement(
      RootCtx.Provider,
      { value: { open, toggle } },
      React.createElement("div", props, children),
    );
  };

  const Item = React.forwardRef(({ children, value, ...props }: any, ref: any) =>
    React.createElement(
      ItemCtx.Provider,
      { value },
      React.createElement("div", { ref, ...props }, children),
    ),
  );
  Item.displayName = "AccordionItem";

  const Header = React.forwardRef(({ children, ...props }: any, ref: any) =>
    React.createElement("h3", { ref, ...props }, children),
  );
  Header.displayName = "AccordionHeader";

  const Trigger = React.forwardRef(({ children, ...props }: any, ref: any) => {
    const { toggle } = React.useContext(RootCtx);
    const value = React.useContext(ItemCtx);
    return React.createElement(
      "button",
      { ref, type: "button", onClick: () => toggle(value), ...props },
      children,
    );
  });
  Trigger.displayName = "AccordionTrigger";

  const Content = React.forwardRef(({ children, ...props }: any, ref: any) => {
    const { open } = React.useContext(RootCtx);
    const value = React.useContext(ItemCtx);
    const isOpen = Array.isArray(open) ? open.includes(value) : open === value;
    if (!isOpen) return null;
    return React.createElement("div", { ref, ...props }, children);
  });
  Content.displayName = "AccordionContent";

  return { Root, Item, Header, Trigger, Content };
});

jest.mock("@radix-ui/react-context", () => ({
  createContext: () => ({
    Provider: ({ children }: any) => {
      const React = require("react");
      return React.createElement(React.Fragment, {}, children);
    },
    Consumer: ({ children }: any) => {
      const React = require("react");
      return React.createElement(React.Fragment, {}, children);
    },
  }),
}));

jest.mock("@radix-ui/react-collection", () => {
  const React = require("react");
  return {
    createCollection: () => ({
      CollectionProvider: ({ children }: any) => React.createElement(React.Fragment, {}, children),
      CollectionSlot: ({ children }: any) => React.createElement(React.Fragment, {}, children),
      useCollection: () => ({ getItems: () => [] }),
    }),
    CollectionProvider: ({ children }: any) => {
      return React.createElement(React.Fragment, {}, children);
    },
  };
});

jest.mock("@radix-ui/react-toggle-group", () => {
  const React = require("react");
  const MockToggleGroup = React.forwardRef(({ children, ...props }: any, ref: any) =>
    React.createElement("div", { ref, ...props }, children)
  );
  MockToggleGroup.displayName = "ToggleGroup";
  
  const MockToggleGroupItem = React.forwardRef(({ children, ...props }: any, ref: any) =>
    React.createElement("button", { ref, ...props }, children)
  );
  MockToggleGroupItem.displayName = "ToggleGroupItem";
  
  return {
    Root: MockToggleGroup,
    Item: MockToggleGroupItem,
  };
});

jest.mock("lucide-react", () => {
  const React = require("react");
  // Proxy factory: any icon name resolves to a generic stub <svg> carrying the
  // kebab-cased icon name as a class (the convention the hand-written mocks
  // used). lucide renders an <svg>, so a stub <div> inside a <p> would report
  // invalid nesting that production never has. New icons never break tests
  // with "Element type is invalid".
  const kebab = (name: string) =>
    name
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
      .toLowerCase();
  const cache: Record<string, unknown> = {};
  return new Proxy(
    { __esModule: true },
    {
      get(target: any, prop: string) {
        if (prop in target) return target[prop];
        if (typeof prop !== "string" || prop === "then") return undefined;
        if (!cache[prop]) {
          const Icon = jest.fn(({ className }: any) =>
            React.createElement("svg", {
              className: `${kebab(prop)} ${className ?? ""}`.trim(),
            }),
          );
          (Icon as any).displayName = prop;
          cache[prop] = Icon;
        }
        return cache[prop];
      },
    },
  );
});

// Mock Login Prompt Banner
jest.mock("@/components/ui/login-prompt-banner", () => ({
  __esModule: true,
  LoginPromptBanner: jest.fn(() => {
    const React = require("react");
    return React.createElement(
      "div",
      { "data-testid": "login-prompt-banner" },
      "Login Prompt",
    );
  }),
}));

// Mock utils
jest.mock("@/lib/utils", () => ({
  ...jest.requireActual("@/lib/utils"),
  cn: jest.fn((...args) => args.filter(Boolean).join(" ")),
}));

// Mock d3 modules
jest.mock("d3-array", () => ({
  bisector: jest.fn(() => ({
    left: jest.fn(),
    right: jest.fn(),
  })),
  extent: jest.fn(),
  max: jest.fn(),
  min: jest.fn(),
}));

jest.mock("d3-scale", () => ({
  ...jest.requireActual("./__mocks__/d3-scale"),
  scaleLinear: jest.fn(() => ({
    domain: jest.fn().mockReturnThis(),
    range: jest.fn().mockReturnThis(),
    invert: jest.fn(),
  })),
  scaleTime: jest.fn(() => ({
    domain: jest.fn().mockReturnThis(),
    range: jest.fn().mockReturnThis(),
    invert: jest.fn(),
  })),
}));

// Mock visx modules
jest.mock("@visx/gradient", () => ({
  LinearGradient: jest.fn(() => null),
}));

jest.mock("@visx/event", () => ({
  localPoint: jest.fn(() => ({ x: 0, y: 0 })),
}));

jest.mock("@visx/tooltip", () => ({
  Tooltip: jest.fn(() => null),
  TooltipWithBounds: jest.fn(() => null),
  useTooltip: jest.fn(() => ({
    tooltipData: null,
    tooltipLeft: 0,
    tooltipTop: 0,
    showTooltip: jest.fn(),
    hideTooltip: jest.fn(),
  })),
}));

// Mock rate limiting
jest.mock("@/lib/rate-limit", () => ({
  rateLimit: jest.fn().mockResolvedValue({
    success: true,
  }),
}));

// Mock common actions
jest.mock("~/app/actions/getStockData", () => ({
  getStockData: jest.fn().mockResolvedValue({
    productCode: "TEST",
    points: [],
    max: null,
    min: null,
  }),
}));

jest.mock("~/app/actions/getTopShorts", () => ({
  getTopShortsData: jest.fn().mockResolvedValue({
    timeSeries: [],
    offset: 0,
  }),
}));

jest.mock("~/app/actions/getStock", () => ({
  getStock: jest.fn().mockResolvedValue({
    productCode: "TEST",
    name: "Test Stock",
    totalProductInIssue: 1000000,
    reportedShortPositions: 50000,
    percentageShorted: 5.0,
  }),
}));

// Mock environment variables
process.env = {
  ...process.env,
  NEXTAUTH_SECRET: "test-secret",
  NEXTAUTH_URL: "http://localhost:3000",
  SHORTS_SERVICE_ENDPOINT: "http://localhost:8080",
};

// Global test utilities
global.ResizeObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));

// Mock IntersectionObserver
global.IntersectionObserver = jest.fn().mockImplementation(() => ({
  observe: jest.fn(),
  unobserve: jest.fn(),
  disconnect: jest.fn(),
}));

// Mock Performance API
if (typeof global.performance === "undefined") {
  global.performance = {} as any;
}
global.performance.mark = jest.fn();
global.performance.measure = jest.fn();
global.performance.now = jest.fn(() => Date.now());
global.performance.getEntriesByType = jest.fn(() => []);
global.performance.getEntriesByName = jest.fn(() => []);

// Console filter for expected test output. React 19 drops the "Warning: "
// prefix. An error caught by an error boundary is logged with console.error
// ("The above error occurred in ..."), an uncaught render error with
// console.warn ("An error occurred in ... Consider adding an error boundary").
const originalError = console.error;
const originalWarn = console.warn;
// Invalid DOM nesting ("In HTML, <div> cannot be a child of <p>.", "<p> cannot
// contain a nested <div>.") is a hydration error in production, so it is not
// expected output. It is recorded below, and the test that logged it fails.
const DOM_NESTING_TEXT = [
  "cannot be a child of",
  "cannot be a descendant of",
  "cannot contain a nested",
];
const domNestingMessages: string[] = [];
const EXPECTED_CONSOLE_TEXT = [
  "asChild", // Catches various asChild prop warnings
  "The above error occurred in", // caught by an error boundary (console.error)
  "Consider adding an error boundary", // uncaught render error (console.warn)
  "Uncaught [Error:", // jsdom reports errors thrown from event handlers and timers
  "reportException",
  "punycode", // Suppress punycode deprecation warnings
];

function consoleText(args: unknown[]): string {
  // Convert all arguments to strings for checking
  return args
    .map((arg) => {
      if (typeof arg === "string") return arg;
      if (arg instanceof Error) return arg.message;
      try {
        return String(arg);
      } catch {
        return "";
      }
    })
    .join(" ");
}

function isExpectedConsoleOutput(args: unknown[]): boolean {
  const message = consoleText(args);
  return EXPECTED_CONSOLE_TEXT.some((text) => message.includes(text));
}

// A test that logs invalid DOM nesting fails: it prints, then throws here.
afterEach(() => {
  if (domNestingMessages.length === 0) return;
  const messages = domNestingMessages.splice(0);
  throw new Error(`invalid DOM nesting logged during this test:\n${messages.join("\n")}`);
});

beforeAll(() => {
  console.error = (...args: any[]) => {
    const message = consoleText(args);
    if (DOM_NESTING_TEXT.some((text) => message.includes(text))) {
      domNestingMessages.push(message);
    }
    if (isExpectedConsoleOutput(args)) return;
    originalError.call(console, ...args);
  };
  console.warn = (...args: any[]) => {
    if (isExpectedConsoleOutput(args)) return;
    originalWarn.call(console, ...args);
  };
});

afterAll(() => {
  console.error = originalError;
  console.warn = originalWarn;
});
