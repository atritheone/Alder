export const accessKeys = ["automaticReading", "blockedDomains"];

function canonicalHost(hostname) {
  return hostname.toLowerCase().replace(/\.$/u, "");
}

export function parseBlockedDomains(input) {
  const domains = new Set();
  for (const entry of input.split(/[\s,]+/u).filter(Boolean)) {
    let url;
    try {
      const address = entry.replace(/^\*\./u, "");
      url = new URL(address.includes("://") ? address : `https://${address}`);
      if (address.startsWith("/")) return { invalid: entry };
    } catch {
      return { invalid: entry };
    }
    const host = canonicalHost(url.hostname);
    const domain = host.length <= 253 &&
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u.test(host);
    if (!/^https?:$/u.test(url.protocol) || url.username || url.password || (!domain && !host.startsWith("["))) {
      return { invalid: entry };
    }
    domains.add(host);
  }
  return { domains: [...domains] };
}

export function siteAccess(hostname, { automaticReading, blockedDomains = [] }, opened = false) {
  const host = canonicalHost(hostname);
  if (blockedDomains.some(domain => host === domain || host.endsWith(`.${domain}`))) return "blocked";
  return automaticReading === false && !opened ? "needs-opening" : "available";
}

export const accessMessage = {
  blocked: "Reading is turned off for this domain.",
  "needs-opening": "Open Alder for this tab to start reading.",
};
