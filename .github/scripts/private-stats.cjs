// Builds the `extras_js` snippet for lowlighter/metrics.
// It rewrites a few base fields to show all-time totals with the private part in brackets,
// hides zero-valued stats and trims the footer to the last update time.
// Needs a classic token with the `repo` scope; without it every private count is 0 and no brackets show.

const formatBytes = n => {
  for (const [u, v] of [["T", 1e12], ["G", 1e9], ["M", 1e6], ["k", 1e3]])
    if (n >= v) return `${(n / v).toFixed(2).slice(0, 4).replace(/\.0*$/, "")} ${u}B`
  return `${n} bytes`
}

module.exports = async ({github, core, login}) => {
  const search = async (type, q) => {
    const {data} = await github.request(`GET /search/${type}`, {q, per_page: 1})
    return data.total_count
  }
  const split = async (type, q) => {
    const [pub, priv] = await Promise.all([search(type, `${q} is:public`), search(type, `${q} is:private`)])
    return {total: pub + priv, priv}
  }

  const commits = await split("commits", `author:${login}`)
  const prs = await split("issues", `author:${login} is:pr`)
  const issues = await split("issues", `author:${login} is:issue`)
  const reviews = await split("issues", `reviewed-by:${login} -author:${login} is:pr`)

  // Same affiliation as metrics' default (owner, forks included in the count).
  const {user} = await github.graphql(
    `query($login: String!) {
      user(login: $login) {
        all: repositories(ownerAffiliations: OWNER) { totalCount totalDiskUsage }
        priv: repositories(ownerAffiliations: OWNER, privacy: PRIVATE) { totalCount totalDiskUsage }
      }
    }`,
    {login},
  )
  const repos = {total: user.all.totalCount, priv: user.priv.totalCount}
  const disk = {total: formatBytes(user.all.totalDiskUsage * 1000), priv: formatBytes(user.priv.totalDiskUsage * 1000)}

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
  const fields = [
    // [pattern matching the stock field text, new text, private part]
    [/^\d+ Commits?$/, plural(commits.total, "Commit", "Commits"), commits.priv],
    [/^\d+ Pull requests? reviewed$/, `${plural(reviews.total, "PR", "PRs")} reviewed`, reviews.priv],
    [/^\d+ Pull requests? opened$/, `${plural(prs.total, "PR", "PRs")} opened`, prs.priv],
    [/^\d+ Issues? opened$/, `${plural(issues.total, "Issue", "Issues")} opened`, issues.priv],
    [/^\d+ Repositor(y|ies)\b/, plural(repos.total, "Repository", "Repositories"), repos.priv],
    [/ used$/, `${disk.total} used`, user.priv.totalDiskUsage ? disk.priv : 0],
  ].map(([re, text, priv]) => [re.source, text, priv ? `(${priv} private)` : ""])

  core.info(JSON.stringify(fields.map(([, text, priv]) => `${text} ${priv}`.trim()), null, 2))

  return `
    const fields = ${JSON.stringify(fields)};
    for (const el of document.querySelectorAll(".field")) {
      const current = el.textContent.replace(/\\s+/g, " ").trim();
      const match = fields.find(([re]) => new RegExp(re).test(current));
      if (!match) continue;
      const [, text, priv] = match;
      for (const node of [...el.childNodes]) if (node.nodeType === Node.TEXT_NODE) node.remove();
      el.append(text);
      if (priv) {
        const span = document.createElement("span");
        span.style.cssText = "margin-left:4px;font-size:12px;color:#959da5";
        span.textContent = priv;
        el.append(span);
      }
    }
    // Hide stats that are zero (e.g. "Member of 0 organizations").
    for (const el of document.querySelectorAll("div.field"))
      if (/(^| )0 /.test(el.textContent.replace(/\\s+/g, " ").trim())) el.remove();
    // Footer: keep only "Last updated <date>".
    for (const span of document.querySelectorAll("footer span")) {
      const text = span.textContent.replace(/\\s+/g, " ").trim();
      const updated = text.match(/^Last updated .*?(?= \\(timezone| with |$)/);
      if (updated) span.textContent = updated[0];
      else span.remove();
    }
  `
}
