/**
 * On-device email syntax checks and high-confidence domain typo suggestions.
 * No network lookups, DNS, or third-party validation.
 */

export const MAX_EMAIL_LENGTH = 254;

const COM_TLD_TYPOS = [
  'con',
  'cmo',
  'ocm',
  'comm',
  'coim',
  'cm',
  'om',
  'cim',
  'vom',
  'xom',
  'cpm',
  'coom',
  'come',
  'comn',
  'clm',
  'fom',
  'dom',
  'cok',
  'co',
] as const;

interface EmailProvider {
  canonicalDomain: string;
  sldTypos: readonly string[];
}

const EMAIL_PROVIDERS: readonly EmailProvider[] = [
  {
    canonicalDomain: 'gmail.com',
    sldTypos: ['gamil', 'gmial', 'gmai', 'gmaill', 'gnail', 'gmal', 'gmali', 'gmsil', 'gmaul', 'gmaik', 'gmaail', 'gmaio'],
  },
  {
    canonicalDomain: 'yahoo.com',
    sldTypos: ['yaho', 'yhaoo', 'yahooo', 'yhoo', 'yaoo', 'yahho', 'yahou', 'yohoo'],
  },
  {
    canonicalDomain: 'hotmail.com',
    sldTypos: ['hotmial', 'hotmal', 'hotmai', 'hotmali', 'hormail', 'hotamil', 'htmail', 'hotmaill', 'homail'],
  },
  {
    canonicalDomain: 'outlook.com',
    sldTypos: ['outlok', 'outloo', 'outlokk', 'outloook', 'outllok', 'ootlook', 'outlok'],
  },
  {
    canonicalDomain: 'icloud.com',
    sldTypos: ['iclod', 'icould', 'icluod', 'icoud', 'iclould', 'icloiud', 'iclud'],
  },
  {
    canonicalDomain: 'live.com',
    sldTypos: ['livee', 'lvie'],
  },
  {
    canonicalDomain: 'msn.com',
    sldTypos: ['msm'],
  },
  {
    canonicalDomain: 'aol.com',
    sldTypos: ['aoll'],
  },
  {
    canonicalDomain: 'proton.me',
    sldTypos: ['protonmail'],
  },
  {
    canonicalDomain: 'protonmail.com',
    sldTypos: ['protonmai', 'protonmial', 'protonmal'],
  },
];

const LOCAL_PART_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_PATTERN = /^(?:[A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9-]*[A-Za-z0-9])$/;
const TLD_PATTERN = /^[A-Za-z]{2,}$/;

function buildDomainTypoMap(): Record<string, string> {
  const map: Record<string, string> = {};

  for (const provider of EMAIL_PROVIDERS) {
    const [canonicalSld, ...canonicalRest] = provider.canonicalDomain.split('.');
    const canonicalTld = canonicalRest.join('.');
    if (!canonicalSld || !canonicalTld) continue;

    const slds = new Set<string>([canonicalSld, ...provider.sldTypos]);
    const tlds = canonicalTld === 'com'
      ? new Set<string>([canonicalTld, ...COM_TLD_TYPOS])
      : new Set<string>([canonicalTld]);

    for (const sld of slds) {
      for (const tld of tlds) {
        const domain = `${sld}.${tld}`;
        if (domain !== provider.canonicalDomain) {
          map[domain] = provider.canonicalDomain;
        }
      }
    }
  }

  // High-confidence full-domain mistakes that the generator does not cover.
  map['googlemail.con'] = 'gmail.com';
  map['googlemail.cmo'] = 'gmail.com';
  map['ymail.con'] = 'yahoo.com';
  map['me.con'] = 'me.com';
  map['mac.con'] = 'mac.com';

  delete map['gmail.com'];
  delete map['proton.me'];
  delete map['protonmail.com'];

  return map;
}

const DOMAIN_TYPO_MAP = buildDomainTypoMap();

export function normalizeEmail(value: string): string {
  return value.trim();
}

function splitEmail(value: string): { local: string; domain: string } | null {
  const email = normalizeEmail(value);
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@') || at === email.length - 1) {
    return null;
  }
  return {
    local: email.slice(0, at),
    domain: email.slice(at + 1),
  };
}

/** Basic syntax check that still allows plus addressing, subdomains, and long TLDs. */
export function isValidEmailAddress(value: string): boolean {
  const email = normalizeEmail(value);
  if (!email || email.length > MAX_EMAIL_LENGTH) return false;
  if (/\s/.test(email)) return false;

  const parts = splitEmail(email);
  if (!parts) return false;

  const { local, domain } = parts;
  if (local.length > 64) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!LOCAL_PART_PATTERN.test(local)) return false;

  if (domain.length > 253) return false;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;

  const labels = domain.split('.');
  if (labels.length < 2) return false;

  for (const label of labels) {
    if (!label || label.length > 63) return false;
    if (!DOMAIN_LABEL_PATTERN.test(label)) return false;
  }

  const tld = labels[labels.length - 1];
  return TLD_PATTERN.test(tld);
}

function isCompleteDomain(domain: string): boolean {
  if (!domain.includes('.')) return false;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;
  const labels = domain.split('.');
  return labels.length >= 2 && labels.every((label) => label.length > 0);
}

/**
 * Suggest a corrected email when the domain is a known, high-confidence typo.
 * Never changes the local part. Returns null for incomplete or unknown domains.
 */
export function suggestEmailCorrection(value: string): string | null {
  const parts = splitEmail(value);
  if (!parts) return null;

  const domain = parts.domain.toLowerCase();
  if (!isCompleteDomain(domain)) return null;

  const correctedDomain = DOMAIN_TYPO_MAP[domain];
  if (!correctedDomain || correctedDomain === domain) return null;

  return `${parts.local}@${correctedDomain}`;
}
