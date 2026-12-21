// Builds the `extras_js` snippet for lowlighter/metrics.
// It rewrites a few base fields to all-time totals that include private work,
// hides zero-valued stats and PR reviews, and trims the footer to the last update time.
// Needs a classic token with the `repo` scope, otherwise only public work is counted.

const formatBytes = n => {
  for (const [u, v] of [["T", 1e12], ["G", 1e9], ["M", 1e6], ["k", 1e3]])
    if (n >= v) return `${(n / v).toFixed(2).slice(0, 4).replace(/\.0*$/, "")} ${u}B`
  return `${n} bytes`
}

module.exports = async ({github, core, login}) => {
  const search = async (type, q) => (await github.request(`GET /search/${type}`, {q, per_page: 1})).data.total_count
  const [commits, prs, issues] = await Promise.all([
    search("commits", `author:${login}`),
    search("issues", `author:${login} is:pr`),
    search("issues", `author:${login} is:issue`),
  ])

  // Same affiliation as metrics' default (owner, forks included in the count).
  const {user: {repositories: repos}} = await github.graphql(
    `query($login: String!) { user(login: $login) { repositories(ownerAffiliations: OWNER) { totalCount totalDiskUsage } } }`,
    {login},
  )

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
  const fields = [
    // [pattern matching the stock field text, new text]
    [/^\d+ Commits?$/, plural(commits, "Commit", "Commits")],
    [/^\d+ Pull requests? opened$/, `${plural(prs, "Pull request", "Pull requests")} opened`],
    [/^\d+ Issues? opened$/, `${plural(issues, "Issue", "Issues")} opened`],
    [/^\d+ Repositor(y|ies)\b/, plural(repos.totalCount, "Repository", "Repositories")],
    [/ used$/, `${formatBytes(repos.totalDiskUsage * 1000)} used`],
  ].map(([re, text]) => [re.source, text])

  core.info(JSON.stringify(fields.map(([, text]) => text), null, 2))

  return `
    const fields = ${JSON.stringify(fields)};
    const clean = el => el.textContent.replace(/\\s+/g, " ").trim();
    for (const el of document.querySelectorAll(".field")) {
      const match = fields.find(([re]) => new RegExp(re).test(clean(el)));
      if (!match) continue;
      for (const node of [...el.childNodes]) if (node.nodeType === Node.TEXT_NODE) node.remove();
      el.append(match[1]);
    }
    // Hide zero stats (e.g. "Member of 0 organizations") and the PR review count.
    for (const el of document.querySelectorAll("div.field"))
      if (/(^| )0 /.test(clean(el)) || /^\\d+ Pull requests? reviewed$/.test(clean(el))) el.remove();
    // Footer: keep only "Last updated <date>".
    for (const span of document.querySelectorAll("footer span")) {
      const updated = clean(span).match(/^Last updated .*?(?= \\(timezone| with |$)/);
      if (updated) span.textContent = updated[0];
      else span.remove();
    }
  `
}
