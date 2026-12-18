const catalog = "https://raw.githubusercontent.com/google/skills/main/index.json";
const officialEntrypoint =
  /^https:\/\/raw\.githubusercontent\.com\/google\/skills\/main\/skills\/(?:[a-zA-Z0-9_-]+\/)+SKILL\.md$/;

function normalize(text) {
  return text.toLowerCase().replace(/[-_]/g, " ").trim();
}

export function searchSkills(index, terms) {
  if (!Array.isArray(index?.skills) || index.skills.length === 0) {
    throw new Error("Google's official skill index contains no skills.");
  }
  const query = terms.map(normalize).filter(Boolean);
  if (!query.length) {
    throw new Error("Provide a service, operation, or skill name to search.");
  }

  return index.skills
    .filter(
      (skill) =>
        typeof skill?.name === "string" &&
        typeof skill.description === "string" &&
        typeof skill.entrypoint === "string" &&
        officialEntrypoint.test(skill.entrypoint) &&
        skill.entrypoint.split("/").at(-2) === skill.name,
    )
    .map(({ name, description, entrypoint }) => {
      const title = normalize(name);
      const text = `${title} ${normalize(description)}`;
      const exactName = title === query.join(" ");
      const titleMatches = query.filter((term) => title.includes(term)).length;
      return {
        name,
        description,
        entrypoint,
        exactName,
        titleMatches,
        matched: query.every((term) => text.includes(term)),
      };
    })
    .filter(({ matched }) => matched)
    .sort(
      (a, b) =>
        Number(b.exactName) - Number(a.exactName) ||
        b.titleMatches - a.titleMatches ||
        a.name.localeCompare(b.name),
    )
    .slice(0, 12)
    .map(({ name, description, entrypoint }) => ({ name, description, entrypoint }));
}

if (import.meta.main) {
  try {
    const terms = process.argv.slice(2);
    if (!terms.some((term) => term.trim())) {
      throw new Error("Usage: node search.mjs <term> [<term> ...]");
    }
    const response = await fetch(catalog, { redirect: "error", signal: AbortSignal.timeout(12000) });
    if (!response.ok) {
      throw new Error(`Official Google skill catalog returned HTTP ${response.status}.`);
    }
    const matches = searchSkills(await response.json(), terms);
    console.log(JSON.stringify(matches, null, 2));
    if (!matches.length) {
      console.error("No verified match. Refine the query before continuing cloud work.");
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(`Google skill lookup failed: ${error.message}`);
    process.exitCode = 1;
  }
}
