export interface Station {
  role: string;
  /** Company name only where Lukas already names it on his public GitHub profile, otherwise the industry. */
  place: string;
  summary: string;
  link?: { label: string; href: string };
}

const profile = "https://github.com/lukas-zech-software";

/** Most recent first. A selection without dates, not a full CV. */
export const stations: Station[] = [
  {
    role: "Head of IT",
    place: "Holding company of a corporate group in the German B2B energy market",
    summary:
      "Mapped the business processes and turned them into a versioned knowledge base that people can query with AI. Set the data protection and compliance rules for business data.",
  },
  {
    role: "Senior Full Stack Developer",
    place: "b.sure · IoT analytics",
    summary:
      "Moved the product into one Nx monorepo, so mismatches between the React client and the NestJS API show up in the editor. Prepared the team with a workshop and daily pairing, and brought coding agents into everyday work.",
  },
  {
    role: "Head of Engineering",
    place: "become.1 · Employee benefits",
    summary:
      "Got business and engineering to use the same terms, which cut regressions caused by unclear requirements. Set up monitoring and incident management on Google Cloud.",
  },
  {
    role: "Co-Founder & CTO",
    place: "Alliado · Restaurant marketing",
    summary:
      "My own startup, built with two partners. I was responsible for everything technical, from the first business use case to daily operation: three web frontends, the Node.js services and the Google Cloud infrastructure.",
    link: { label: "See selected platform code", href: `${profile}/pwa-ddd-showcase` },
  },
  {
    role: "Freelance Software Engineer",
    place: "SaaS, e-commerce and industrial IoT",
    summary:
      "Client work from cloud platforms to embedded Linux devices, including payments, voice calls, workflow tools and remote device management. I also trained client teams in TypeScript and test-driven development.",
    link: { label: "See earlier IoT code", href: `${profile}/rpi-nest-api` },
  },
  {
    role: "Full Stack Developer",
    place: "CHECK24 · Comparison portal",
    summary:
      "Built web applications with C# and .NET while the company grew into one of the first German unicorns.",
  },
  {
    role: "Where it started",
    place: "Vocational training (IHK)",
    summary:
      "Qualified as a Computer Science Expert for software development, after building small programs and tools at school.",
  },
];

export interface Fact {
  label: string;
  value: string;
}

export const facts: Fact[] = [
  {
    label: "Build",
    value: "TypeScript, Node.js, NestJS, React, Next.js, PostgreSQL, domain-driven design",
  },
  { label: "Run", value: "Google Cloud, Kubernetes, Docker, CI/CD, monitoring" },
  { label: "With agents", value: "Claude Code, OpenAI Codex, GitHub Spec Kit, MCP" },
  { label: "Open source", value: "Contributed to DefinitelyTyped, InversifyJS and node-lmdb" },
  { label: "Languages", value: "German (native), English (fluent)" },
];
