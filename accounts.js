const fs = require('fs');
const path = require('path');

const inputFolder = path.join(__dirname, 'cuentas');
const outputPath = path.join(__dirname, 'accounts.json');

const COUNTRY_ALIASES = {
  PE: 'PE', PERU: 'PE', 'PERÚ': 'PE',
  CO: 'CO', COL: 'CO', COLOMBIA: 'CO',
  BR: 'BR', BRAZIL: 'BR', BRASIL: 'BR',
  AR: 'AR', ARGENTINA: 'AR',
  CL: 'CL', CHILE: 'CL',
  MX: 'MX', MEXICO: 'MX', 'MÉXICO': 'MX',
  US: 'US', USA: 'US', 'UNITED STATES': 'US', 'ESTADOS UNIDOS': 'US',
  DE: 'DE', GERMANY: 'DE', ALEMANIA: 'DE',
  FR: 'FR', FRANCE: 'FR', FRANCIA: 'FR',
  ES: 'ES', SPAIN: 'ES', 'ESPAÑA': 'ES',
  IT: 'IT', ITALY: 'IT', ITALIA: 'IT',
  GB: 'GB', UK: 'GB', 'UNITED KINGDOM': 'GB', 'REINO UNIDO': 'GB',
  IN: 'IN', INDIA: 'IN',
  TR: 'TR', TURKEY: 'TR', TURQUIA: 'TR', 'TURQUÍA': 'TR',
  JO: 'JO', JORDAN: 'JO',
  IL: 'IL', ISRAEL: 'IL',
  CA: 'CA', CANADA: 'CA', CANADÁ: 'CA',
  UY: 'UY', URUGUAY: 'UY',
  PY: 'PY', PARAGUAY: 'PY',
  BO: 'BO', BOLIVIA: 'BO',
  EC: 'EC', ECUADOR: 'EC',
  VE: 'VE', VENEZUELA: 'VE'
};

const COUNTRY_NAMES = {
  PE: 'Peru', CO: 'Colombia', BR: 'Brazil', AR: 'Argentina', CL: 'Chile',
  MX: 'Mexico', US: 'United States', DE: 'Germany', FR: 'France', ES: 'Spain',
  IT: 'Italy', GB: 'United Kingdom', IN: 'India', TR: 'Turkey', JO: 'Jordan',
  IL: 'Israel', CA: 'Canada', UY: 'Uruguay', PY: 'Paraguay', BO: 'Bolivia',
  EC: 'Ecuador', VE: 'Venezuela'
};

const REGION_MAP = {
  PE: 'america_sur', CO: 'america_sur', BR: 'america_sur', AR: 'america_sur',
  CL: 'america_sur', UY: 'america_sur', PY: 'america_sur', BO: 'america_sur',
  EC: 'america_sur', VE: 'america_sur',
  US: 'america_norte', MX: 'america_norte', CA: 'america_norte',
  ES: 'europa', FR: 'europa', DE: 'europa', GB: 'europa', IT: 'europa', TR: 'europa',
  IN: 'otros', JO: 'otros', IL: 'otros'
};

function normalizeText(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

function normalizeCountry(value = '') {
  const clean = normalizeText(value);
  return COUNTRY_ALIASES[clean] || clean;
}

function getCountryCode(rawCountry = '') {
  const match = String(rawCountry).match(/\(([A-Z]{2})\)/i);
  if (match) return normalizeCountry(match[1]);

  const cleaned = String(rawCountry)
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/[()]/g, ' ')
    .trim();

  const parts = cleaned.split(/\s+/);
  const last = parts[parts.length - 1] || '';
  const normalizedLast = normalizeCountry(last);

  if (normalizedLast.length === 2) return normalizedLast;

  return normalizeCountry(cleaned);
}

function getCountryName(rawCountry = '') {
  const code = getCountryCode(rawCountry);
  if (COUNTRY_NAMES[code]) return COUNTRY_NAMES[code];

  return String(rawCountry)
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/\([A-Z]{2}\)/gi, '')
    .trim();
}

function getRegionFromCode(code = '') {
  return REGION_MAP[code] || 'otros';
}

function getAllTxtFiles(dirPath, arrayOfFiles = []) {
  if (!fs.existsSync(dirPath)) return arrayOfFiles;

  const files = fs.readdirSync(dirPath);

  files.forEach((file) => {
    const fullPath = path.join(dirPath, file);
    if (fs.statSync(fullPath).isDirectory()) {
      arrayOfFiles = getAllTxtFiles(fullPath, arrayOfFiles);
    } else if (file.endsWith('.txt')) {
      arrayOfFiles.push(fullPath);
    }
  });

  return arrayOfFiles;
}

// Procesa el primer formato: "Account Details:"
function parseFormat1(blockText) {
  const countryMatch = blockText.match(/Country:\s*([A-Za-z0-9_-]+)/i);
  const expiresMatch = blockText.match(/Expires:\s*([\d\-:\s]+?)(?=\s*LNK|\n|$)/i);
  const pcLinkMatch = blockText.match(/LNK PC:\s*(https?:\/\/[^\s]+)/i);
  const phoneLinkMatch = blockText.match(/LNK Celular:\s*(https?:\/\/[^\s]+)/i);
  const cookieMatch = blockText.match(/Cookie NetflixId:\s*(.*?)(?=\s+Bot:|$)/is);

  const rawCountry = countryMatch ? countryMatch[1].trim() : 'US';
  const countryCode = getCountryCode(rawCountry);
  const country = getCountryName(rawCountry);
  const region = getRegionFromCode(countryCode);
  const expires = expiresMatch ? expiresMatch[1].trim() : '';

  return {
    country,
    countryCode,
    region,
    expires,
    nextBillingDate: expires,
    pcLoginUrl: pcLinkMatch ? pcLinkMatch[1].trim() : '',
    phoneLoginUrl: phoneLinkMatch ? phoneLinkMatch[1].trim() : '',
    cookie: cookieMatch ? cookieMatch[1].trim() : '',
    status: 'available',
    assignedTo: null,
    assignedAt: null
  };
}

// Procesa el segundo formato: "NETFLIX PREMIUM ACCOUNT"
function parseFormat2(blockText) {
  const countryMatch = blockText.match(/Country:\s*(.*?)(?=\n|$)/i);
  const expiresMatch = blockText.match(/Next Billing:\s*(.*?)(?=\n|$)/i);
  const pcLinkMatch = blockText.match(/💻\s*PC:\s*(https?:\/\/[^\s]+)/i);
  const phoneLinkMatch = blockText.match(/📱\s*Phone:\s*(https?:\/\/[^\s]+)/i);

  // Extraer las cookies de Netscape (líneas que empiezan con .netflix.com)
  const cookieLines = blockText
    .split('\n')
    .filter(line => line.trim().startsWith('.netflix.com'));

  let netflixId = '';
  let secureNetflixId = '';
  let gsid = '';
  let nfvdid = '';

  cookieLines.forEach(line => {
    const parts = line.split('\t');
    if (parts.length >= 7) {
      const name = parts[5].trim();
      const value = parts[6].trim();
      if (name === 'NetflixId') netflixId = value;
      if (name === 'SecureNetflixId') secureNetflixId = value;
      if (name === 'gsid') gsid = value;
      if (name === 'nfvdid') nfvdid = value;
    }
  });

  // Reconstruir la cadena de la cookie combinada
  let fullCookie = '';
  if (netflixId) fullCookie += netflixId;
  if (secureNetflixId) fullCookie += `;SecureNetflixId=${secureNetflixId}`;
  if (gsid) fullCookie += `;gsid=${gsid}`;
  if (nfvdid) fullCookie += `;nfvdid=${nfvdid}`;

  const rawCountry = countryMatch ? countryMatch[1].trim() : 'US';
  const countryCode = getCountryCode(rawCountry);
  const country = getCountryName(rawCountry);
  const region = getRegionFromCode(countryCode);
  const expires = expiresMatch ? expiresMatch[1].trim() : '';

  return {
    country,
    countryCode,
    region,
    expires,
    nextBillingDate: expires,
    pcLoginUrl: pcLinkMatch ? pcLinkMatch[1].trim() : '',
    phoneLoginUrl: phoneLinkMatch ? phoneLinkMatch[1].trim() : '',
    cookie: fullCookie,
    status: 'available',
    assignedTo: null,
    assignedAt: null
  };
}

function buildAccountsFile() {
  const txtFiles = getAllTxtFiles(inputFolder);

  if (txtFiles.length === 0) {
    console.log(`❌ No se encontraron archivos .txt en la carpeta: ${inputFolder}`);
    return;
  }

  const parsedAccounts = [];

  for (const filePath of txtFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');

    // 1. Intentar dividir por Formato 1 (Account Details:)
    if (raw.includes('Account Details:')) {
      const blocks = raw.split(/Account Details:/gi);
      for (const block of blocks) {
        if (block.includes('Cookie NetflixId:')) {
          const parsed = parseFormat1(block);
          if (parsed.cookie) parsedAccounts.push(parsed);
        }
      }
    }

    // 2. Intentar dividir por Formato 2 (NETFLIX PREMIUM ACCOUNT)
    if (raw.includes('NETFLIX PREMIUM ACCOUNT')) {
      const blocks = raw.split(/NETFLIX PREMIUM ACCOUNT/gi);
      for (const block of blocks) {
        if (block.includes('RAW COOKIE') || block.includes('.netflix.com')) {
          const parsed = parseFormat2(block);
          if (parsed.cookie) parsedAccounts.push(parsed);
        }
      }
    }
  }

  const uniqueAccounts = [];
  const seenCookies = new Set();
  let duplicatesFound = 0;

  for (const account of parsedAccounts) {
    const normalizedCookie = account.cookie.replace(/\s+/g, '');

    if (seenCookies.has(normalizedCookie)) {
      duplicatesFound++;
      continue;
    }

    seenCookies.add(normalizedCookie);
    account.id = `acc_${String(uniqueAccounts.length + 1).padStart(6, '0')}`;
    uniqueAccounts.push(account);
  }

  fs.writeFileSync(
    outputPath,
    JSON.stringify({ accounts: uniqueAccounts }, null, 2),
    'utf8'
  );

  console.log(`✅ accounts.json generado con éxito.`);
  console.log(`📦 Cuentas únicas guardadas: ${uniqueAccounts.length}`);
  if (duplicatesFound > 0) {
    console.log(`⚠️ Se descartaron ${duplicatesFound} cookie(s) duplicada(s).`);
  }
}

buildAccountsFile();