require('dotenv').config();
const fs = require('fs');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');

const {
  BOT_TOKEN,
  OWNER_IDS = '',
  BOT_NAME = 'NT Bot',
  BOT_USERNAME = '',
  TOKEN_PRICE_PEN = '2.00',
  TOKEN_PRICE_USD = '0.55',
  ACCOUNT_COST_TOKENS = '1',
  REFERRAL_REWARD_TOKENS = '1'
} = process.env;

if (!BOT_TOKEN) {
  throw new Error('Falta BOT_TOKEN en el archivo .env');
}

const ownerIds = OWNER_IDS
  .split(',')
  .map(v => v.trim())
  .filter(Boolean);

const dbPath = path.join(__dirname, 'db.json');
const accountsPath = path.join(__dirname, 'accounts.json');
const sessions = new Map();

const REGIONS = {
  europa: 'Europa',
  america_sur: 'América del Sur',
  america_norte: 'América del Norte',
  otros: 'Otros continentes'
};

const REGION_FLAGS = {
  europa: '🇪🇺',
  america_sur: '🌎',
  america_norte: '🌎',
  otros: '🌍'
};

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

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

function isOwner(userId) {
  return ownerIds.includes(String(userId));
}

function ownerHasInfiniteTokens(userId) {
  return isOwner(userId);
}

function ensureFiles() {
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(
      dbPath,
      JSON.stringify(
        {
          users: {},
          purchaseRequests: [],
          grantLogs: [],
          deliveryLogs: [],
          activityLogs: [],
          giftCodes: []
        },
        null,
        2
      ),
      'utf8'
    );
  }

  if (!fs.existsSync(accountsPath)) {
    fs.writeFileSync(
      accountsPath,
      JSON.stringify({ accounts: [] }, null, 2),
      'utf8'
    );
  }
}

function readJson(filePath, fallback) {
  try {
    ensureFiles();
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return fallback;
  }
}

function writeJson(filePath, data) {
  ensureFiles();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function readDb() {
  const db = readJson(dbPath, {});

  if (!db.users || typeof db.users !== 'object') db.users = {};
  if (!Array.isArray(db.purchaseRequests)) db.purchaseRequests = [];
  if (!Array.isArray(db.redeemRequests)) db.redeemRequests = [];
  if (!Array.isArray(db.grantLogs)) db.grantLogs = [];
  if (!Array.isArray(db.deliveryLogs)) db.deliveryLogs = [];
  if (!Array.isArray(db.activityLogs)) db.activityLogs = [];
  if (!Array.isArray(db.giftCodes)) db.giftCodes = [];

  return db;
}

function writeDb(db) {
  writeJson(dbPath, db);
}

function readAccountsDb() {
  const data = readJson(accountsPath, { accounts: [] });
  if (!Array.isArray(data.accounts)) data.accounts = [];
  return data;
}

function writeAccountsDb(data) {
  writeJson(accountsPath, data);
}

function money(value) {
  return Number(value || 0).toFixed(2);
}

function escapeMd(text = '') {
  return String(text).replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
}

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

function countryNameFromAny(value = '') {
  const code = normalizeCountry(value);
  return COUNTRY_NAMES[code] || String(value).trim() || code;
}

function accountRegion(account = {}) {
  return String(account.region || '').trim().toLowerCase();
}

function accountCountryCode(account = {}) {
  if (account.countryCode) return normalizeCountry(account.countryCode);

  const raw = String(account.country || '').trim();
  if (!raw) return '';

  const match = raw.match(/\(([A-Z]{2})\)/i);
  if (match) return normalizeCountry(match[1]);

  const parts = raw.split(/\s+/);
  const last = parts[parts.length - 1] || '';
  const normalizedLast = normalizeCountry(last);

  if (normalizedLast.length === 2) return normalizedLast;
  return normalizeCountry(raw);
}

function accountCountryName(account = {}) {
  const code = accountCountryCode(account);
  if (code && COUNTRY_NAMES[code]) return COUNTRY_NAMES[code];
  return String(account.country || '').trim();
}

function getUserById(telegramId) {
  const db = readDb();
  return db.users[String(telegramId)] || null;
}

function saveUser(user) {
  const db = readDb();
  db.users[String(user.telegramId)] = {
    ...user,
    isOwner: isOwner(user.telegramId),
    ownerChatId: isOwner(user.telegramId)
      ? String(user.ownerChatId || user.telegramId)
      : null,
    lastSeenAt: new Date().toISOString()
  };
  writeDb(db);
  return db.users[String(user.telegramId)];
}

function addPurchaseRequest(data) {
  const db = readDb();
  db.purchaseRequests.push({
    ...data,
    createdAt: new Date().toISOString()
  });
  writeDb(db);
}

function addRedeemRequest(data) {
  const db = readDb();
  db.redeemRequests.push({
    ...data,
    createdAt: new Date().toISOString()
  });
  writeDb(db);
}

function addGrantLog(data) {
  const db = readDb();
  db.grantLogs.push({
    ...data,
    createdAt: new Date().toISOString()
  });
  writeDb(db);
}

function logDelivery(data) {
  const db = readDb();
  db.deliveryLogs.push({
    ...data,
    createdAt: new Date().toISOString()
  });
  writeDb(db);
}

function addActivityLog(data) {
  const db = readDb();

  if (!Array.isArray(db.activityLogs)) {
    db.activityLogs = [];
  }

  db.activityLogs.push({
    ...data,
    createdAt: new Date().toISOString()
  });

  writeDb(db);
}

function buildReferralLink(user) {
  if (!BOT_USERNAME) return 'Configura BOT_USERNAME en \\.env';
  return escapeMd(`https://t.me/${BOT_USERNAME}?start=ref_${user.telegramId}`);
}

function getProfileText(user) {
  return [
    '👤 *Mi perfil*',
    '',
    `🆔 ID: \`${user.telegramId}\``,
    `🙍 Nombre: *${escapeMd(user.firstName || 'Usuario')}*`,
    `🔗 Username: @${escapeMd(user.username || 'sin_username')}`,
    `🪙 Balance: *${displayBalance(user)} tokens*`,
    `👥 Referidos: *${user.referralCount || 0}*`,
    `🎁 Tokens por referido: *${user.referralRewards || 0}*`,
    `📨 Referido por: *${escapeMd(user.referredBy ? String(user.referredBy) : 'Nadie')}*`,
    '',
    '*Link de invitación:*',
    buildReferralLink(user)
  ].join('\n');
}

async function notifyOwnerEvent(title, lines = []) {
  const text = [
    `📢 *${escapeMd(title)}*`,
    '',
    ...lines
  ].join('\n');

  return notifyOwner(text);
}

function getTermsText() {
  return [
    '📜 *Términos, Condiciones y Políticas*',
    '',
    '🌐 *1\\. Naturaleza del Servicio y Canales:*',
    'Este bot es una plataforma automatizada de gestión de tokens y acceso a recursos digitales\\. Utiliza únicamente nuestros canales oficiales para cualquier consulta o soporte\\.',
    '',
    '⚠️ *2\\. Naturaleza y Variabilidad del Stock Digital:*',
    '',
    '• *Ciclo de Vida Variable:* El usuario comprende y acepta expresamente que las cuentas provienen de lotes externos\\, por lo que su tiempo de vigencia es variable y\\, en determinados casos\\, puede ser de corta duración o impredecible\\. La adquisición mediante tokens no garantiza una extensión de tiempo fija más allá del momento de entrega y verificación de acceso inicial\\.',
    '',
    '• *Variaciones de Idioma y Configuración Regional:* Las cuentas pueden pertenecer a mercados internacionales\\, por lo que es posible que el idioma predeterminado\\, las divisas o los catálogos correspondan a otras regiones\\. El usuario acepta estas variaciones como una característica propia del servicio\\.',
    '',
    '• *Renuncia de Reclamos por Desgaste:* Al realizar la generación\\, el usuario libera al administrador de cualquier responsabilidad ante bloqueos posteriores\\, caídas de la cuenta tras su primer uso exitoso o diferencias idiomáticas\\, procediendo únicamente el reporte en caso de fallos críticos de acceso en el primer minuto\\.',
    '',
    '🔒 *3\\. Responsabilidad Operativa:*',
    'Queda estrictamente prohibido intentar cambiar correos, contraseñas o datos de perfil\\. Cualquier modificación no autorizada anula automáticamente cualquier soporte\\.',
    '',
    '💳 *4\\. Política de Reembolsos:*',
    'No se aplican reembolsos en créditos por referencias o registros gratuitos\\. Solo aplican compensaciones bajo fallos críticos de origen imputables al bot \\(como errores de enlace\\)\\.',
    '',
    '🛠️ *5\\. Límites de Soporte:*',
    'El soporte y la administración únicamente procesan reposiciones por fallos técnicos directos \\(link roto, cookies defectuosas de fábrica\\)\\. Otros imprevistos quedan fuera de garantía\\.',
    '',
    '_Al usar este bot, confirmas que has leído y aceptado todas estas normativas\\._'
  ].join('\n');
}

function getFaqMenu() {
  return {
    parse_mode: 'MarkdownV2',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🍪 ¿Cómo usar la Cookie?', callback_data: 'faq_cookie' }],
        [{ text: '📖 ¿Cómo abrir los links?', callback_data: 'faq_links' }],
        [{ text: '🪙 ¿Cómo funcionan los tokens?', callback_data: 'faq_tokens' }],
        [{ text: '⬅️ Volver al menú', callback_data: 'back_home' }]
      ]
    }
  };
}

function getFaqAnswer(topic) {
  switch (topic) {
    case 'cookie':
      return [
        '🍪 *Uso del Método de Cookies*',
        '',
        'Si experimentas bloqueos de región o IP al intentar acceder directamente con el enlace:',
        '1\\. Instala una extensión de navegador compatible con importación de cookies \\(como _Cookie\\-Editor_\\)\\.',
        '2\\. Copia el código de la cookie proporcionado en el formato de entrega\\.',
        '3\\. Importa la cookie en el sitio web oficial para acceder de manera directa sin restricciones\\.'
      ].join('\n');
    case 'links':
      return [
        '📖 *Cómo abrir los enlaces correctamente*',
        '',
        '• Asegúrate de abrir los enlaces en una ventana de incógnito o limpiar datos previos si la sesión anterior interfiere\\.',
        '• Si el enlace presenta fallos de origen o redirecciones infinitas, repórtalo de inmediato siguiendo las pautas de soporte del bot\\.'
      ].join('\n');
    case 'tokens':
      return [
        '🪙 *Funcionamiento de los Tokens*',
        '',
        '• Los tokens son la moneda interna del bot utilizada para generar y adquirir cuentas de forma automatizada\\.',
        '• Puedes obtener saldo mediante recargas o compartiendo tu enlace de referido con otros usuarios\\.',
        '• Los tokens de bonificación por registro o referidos no son reembolsables bajo ninguna circunstancia\\.'
      ].join('\n');
    default:
      return '❓ Información no encontrada\\.';
  }
}

function getOrCreateUser(from) {
  const db = readDb();
  const telegramId = String(from.id);
  let isNew = false;

  if (!db.users[telegramId]) {
    db.users[telegramId] = {
      telegramId,
      firstName: from.first_name || 'Usuario',
      username: from.username || 'sin_username',
      balance: 0,
      isOwner: isOwner(telegramId),
      ownerChatId: isOwner(telegramId) ? String(from.id) : null,
      referredBy: null,
      referralCount: 0,
      referralRewards: 0,
      createdAt: new Date().toISOString(),
      registeredAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString()
    };
    isNew = true;
  } else {
    db.users[telegramId].firstName = from.first_name || db.users[telegramId].firstName;
    db.users[telegramId].username = from.username || db.users[telegramId].username;
    db.users[telegramId].isOwner = isOwner(telegramId);
    db.users[telegramId].lastSeenAt = new Date().toISOString();

    if (isOwner(telegramId)) {
      db.users[telegramId].ownerChatId = String(from.id);
    }
  }

  writeDb(db);
  return {
    user: db.users[telegramId],
    isNew
  };
}

async function processReferral(newUser, startPayload) {
  if (!startPayload) return;
  if (!startPayload.startsWith('ref_')) return;
  if (newUser.referredBy) return;

  const inviterId = startPayload.replace('ref_', '').trim();
  if (!/^\d+$/.test(inviterId)) return;
  if (String(inviterId) === String(newUser.telegramId)) return;

  const inviter = getUserById(inviterId);
  if (!inviter) return;

  const reward = Number(REFERRAL_REWARD_TOKENS);

  newUser.referredBy = inviter.telegramId;
  saveUser(newUser);

  if (!ownerHasInfiniteTokens(inviter.telegramId)) {
    inviter.balance += reward;
  }

  inviter.referralCount = Number(inviter.referralCount || 0) + 1;
  inviter.referralRewards = Number(inviter.referralRewards || 0) + reward;
  saveUser(inviter);

  addActivityLog({
    type: 'referral_reward',
    inviterId: inviter.telegramId,
    invitedUserId: newUser.telegramId,
    reward
  });

  await notifyOwnerEvent('Nuevo referido premiado', [
    `👤 Invitador: ${escapeMd(inviter.firstName || 'Usuario')}`,
    `🆔 Invitador ID: ${inviter.telegramId}`,
    `👤 Nuevo usuario: ${escapeMd(newUser.firstName || 'Usuario')}`,
    `🆔 Nuevo usuario ID: ${newUser.telegramId}`,
    `🎁 Recompensa: ${reward} token\\(s\\)`
  ]);

  try {
    await bot.sendMessage(
      inviter.telegramId,
      [
        '🎉 *¡Ganaste tokens por referido\\!*',
        '',
        `El usuario *${escapeMd(newUser.firstName || 'Usuario')}* inició el bot con tu link\\.`,
        `🎁 Recompensa: *${reward} token\\(s\\)*`,
        `🪙 Nuevo balance: *${displayBalance(getUserById(inviter.telegramId))} tokens*`
      ].join('\n'),
      { parse_mode: 'MarkdownV2' }
    );
  } catch (_) {}
}

function getOwnerPrivateChatId() {
  const db = readDb();
  const owner = Object.values(db.users).find(u => u.isOwner && u.ownerChatId);
  return owner ? owner.ownerChatId : null;
}

async function notifyOwner(text) {
  const ownerChatId = getOwnerPrivateChatId();
  if (!ownerChatId) return false;

  try {
    await bot.sendMessage(ownerChatId, text, { parse_mode: 'MarkdownV2' });
    return true;
  } catch (error) {
    return false;
  }
}

function displayBalance(user) {
  return ownerHasInfiniteTokens(user.telegramId) ? '∞' : String(user.balance);
}

function getHomeText(user) {
  return [
    `✨ *${escapeMd(BOT_NAME)}*`,
    '',
    `👤 Usuario: *${escapeMd(user.firstName || 'Usuario')}*`,
    `🪙 Balance: *${displayBalance(user)} tokens*`,
    `💵 Precio token: *S/ ${escapeMd(money(TOKEN_PRICE_PEN))}*`,
    `💵 Precio token USD: *$${escapeMd(money(TOKEN_PRICE_USD))}*`,
    `🎁 Costo por cuenta: *${ACCOUNT_COST_TOKENS} token\\(s\\)*`,
    '',
    user.isOwner
      ? '🛡️ Tienes acceso owner con tokens infinitos\\.'
      : 'Usa el menú para generar cuenta o gestionar tokens\\.'
  ].join('\n');
}

function getMainMenu(user) {
  const generateButtonText = user.isOwner ? '🌍 Elige Región' : '🎲 Generar';

  const rows = [
    [{ text: generateButtonText, callback_data: 'generate_link' }],
    [{ text: '👤 Mi Perfil', callback_data: 'my_profile' }],
    [{ text: '🪙 Comprar Tokens', callback_data: 'buy_tokens' }],
    [{ text: '👤 Mi Balance', callback_data: 'my_balance' }]
  ];

  if (user.isOwner) {
    rows.push([{ text: '🛡️ Panel Owner', callback_data: 'owner_panel' }]);
  }
  rows.push([{ text: '📜 Términos y Condiciones', callback_data: 'terms_conditions' }]);
  rows.push([{ text: '❓ Centro de Ayuda (FAQ)', callback_data: 'faq_main' }]);
  rows.push([{ text: '📢 Reportar Problema', callback_data: 'report_issue' }]);
  rows.push([{ text: '🔄 Actualizar', callback_data: 'refresh_home' }]);

  return {
    parse_mode: 'MarkdownV2',
    reply_markup: {
      inline_keyboard: rows
    }
  };
}

function getBackMenu(target = 'back_home', label = '⬅️ Volver') {
  return {
    parse_mode: 'MarkdownV2',
    reply_markup: {
      inline_keyboard: [[{ text: label, callback_data: target }]]
    }
  };
}

function getOwnerMenu() {
  return {
    parse_mode: 'MarkdownV2',
    reply_markup: {
      inline_keyboard: [
        [{ text: '➕ Dar Tokens', callback_data: 'owner_give_tokens' }],
        [{ text: '📋 Ver Solicitudes', callback_data: 'owner_requests' }],
        [{ text: '👥 Ver Usuarios', callback_data: 'owner_users' }],
        [{ text: '📦 Ver Stock', callback_data: 'owner_stock' }],
        [{ text: '🧾 Registrador', callback_data: 'owner_activity' }],
        [{ text: '📊 Estadísticas Avanzadas', callback_data: 'owner_stats' }], // <-- AÑADIDO (Opción 4)
        [{ text: '⬅️ Volver al menú', callback_data: 'back_home' }]
      ]
    }
  };
}

function getRegionsMenu() {
  return {
    parse_mode: 'MarkdownV2',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🇪🇺 Europa', callback_data: 'region|europa' }],
        [{ text: '🌎 América del Sur', callback_data: 'region|america_sur' }],
        [{ text: '🌎 América del Norte', callback_data: 'region|america_norte' }],
        [{ text: '🌍 Otros continentes', callback_data: 'region|otros' }],
        [{ text: '⬅️ Volver al menú', callback_data: 'back_home' }]
      ]
    }
  };
}

function getCountriesForRegion(regionKey) {
  const accountsDb = readAccountsDb();
  const regionAccounts = accountsDb.accounts.filter(
    a => accountRegion(a) === String(regionKey).trim().toLowerCase() && a.status === 'available'
  );

  const map = new Map();

  for (const account of regionAccounts) {
    const code = accountCountryCode(account);
    const name = accountCountryName(account);

    if (!code && !name) continue;

    const key = code || normalizeText(name);

    if (!map.has(key)) {
      map.set(key, {
        code: code || '',
        label: name || code || 'Unknown'
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
}

function buildCountriesMenu(regionKey) {
  const countries = getCountriesForRegion(regionKey);

  const rows = countries.map(item => [
    {
      text: item.label,
      callback_data: `country|${regionKey}|${item.code || normalizeText(item.label).slice(0, 20)}`
    }
  ]);

  rows.push([{ text: '⬅️ Regiones', callback_data: 'generate_link' }]);

  return {
    parse_mode: 'MarkdownV2',
    reply_markup: {
      inline_keyboard: rows
    }
  };
}

function getFirstAvailableAccount(regionKey, countryInput) {
  const wanted = normalizeCountry(countryInput);
  const accountsDb = readAccountsDb();

  return (
    accountsDb.accounts.find(a => {
      if (accountRegion(a) !== String(regionKey).trim().toLowerCase()) return false;
      if (a.status !== 'available') return false;

      const storedCode = accountCountryCode(a);
      const storedName = normalizeCountry(accountCountryName(a));

      return storedCode === wanted || storedName === wanted;
    }) || null
  );
}

function consumeAccount(accountId, userId) {
  const accountsDb = readAccountsDb();
  const index = accountsDb.accounts.findIndex(a => a.id === accountId);

  if (index === -1) return null;

  accountsDb.accounts[index].status = 'used';
  accountsDb.accounts[index].assignedTo = String(userId);
  accountsDb.accounts[index].assignedAt = new Date().toISOString();

  writeAccountsDb(accountsDb);
  return accountsDb.accounts[index];
}

function formatAccountMessage(account, userBalance = '') {
  const countryCode = escapeMd(accountCountryCode(account) || 'US');
  const expires = escapeMd(account.nextBillingDate || account.expires || 'N/A');
  const linkPc = account.pcLoginUrl || 'N/A';
  const linkCelular = account.phoneLoginUrl || 'N/A';
  const cookie = account.cookie || 'N/A';
  
  const rawBot = BOT_USERNAME ? BOT_USERNAME.replace(/^@/, '') : 'NTFLIX_bot';
  const botUser = escapeMd(`@${rawBot}`);
  const balanceStr = escapeMd(String(userBalance || '∞'));

  return [
    `Account Details:`,
    ` • Country: ${countryCode}`,
    ` • Expires: ${expires}`,
    ``,
    `🔗 *LNK PC:*`,
    `\`${linkPc}\``,
    ``,
    `📱 *LNK Celular:*`,
    `\`${linkCelular}\``,
    ``,
    `📌 *IMPORTANTE:* Si el Link te rebota al Login \\(Geo\\-Bloqueo o IP inválida\\), la cuenta SÍ ESTÁ VIVA\\.`,
    `Usa 'Cookie\\-Editor', entra a netflix\\.com, añade la Cookie de abajo como "NetflixId" y dale F5\\.`,
    ``,
    `🍪 *Cookie NetflixId:*`,
    `\`${cookie}\``,
    ``,
    `🤖 Bot: ${botUser} \\| 🪙 Balance: ${balanceStr}`
  ].join('\n');
}

function buildRequestsText() {
  const db = readDb();
  const purchases = db.purchaseRequests.slice(-5).reverse();
  const redeems = db.redeemRequests.slice(-5).reverse();

  return [
    '📋 *Solicitudes recientes*',
    '',
    '*Compras:*',
    ...(purchases.length
      ? purchases.map((r, i) => `${i + 1}\\. user \`${escapeMd(r.telegramId)}\` \\| ${escapeMd(r.amount)} tk \\| ${escapeMd(r.status || '')}`)
      : ['Sin compras registradas']),
    '',
    '*Canjes:*',
    ...(redeems.length
      ? redeems.map((r, i) => `${i + 1}\\. user \`${escapeMd(r.telegramId)}\` \\| ${escapeMd(r.amount)} tk \\| ${escapeMd(r.status || '')}`)
      : ['Sin canjes registrados'])
  ].join('\n');
}

function buildUsersText() {
  const db = readDb();
  const users = Object.values(db.users)
    .sort((a, b) => {
      const balanceA = ownerHasInfiniteTokens(a.telegramId) ? 999999999 : Number(a.balance || 0);
      const balanceB = ownerHasInfiniteTokens(b.telegramId) ? 999999999 : Number(b.balance || 0);
      return balanceB - balanceA;
    })
    .slice(0, 30);

  return [
    '👥 *Usuarios registrados*',
    '',
    ...(users.length
      ? users.map((u, i) => `${i + 1}\\. ${escapeMd(u.firstName || 'Usuario')} \\| ID ${u.telegramId} \\| ${ownerHasInfiniteTokens(u.telegramId) ? '∞' : u.balance} tk${u.isOwner ? ' \\| owner' : ''}`)
      : ['No hay usuarios todavía'])
  ].join('\n');
}

function buildStockText() {
  const accountsDb = readAccountsDb();

  const counts = {
    europa: 0,
    america_sur: 0,
    america_norte: 0,
    otros: 0
  };

  for (const account of accountsDb.accounts) {
    const region = accountRegion(account);
    if (account.status === 'available' && counts[region] !== undefined) {
      counts[region]++;
    }
  }

  return [
    '📦 *Stock disponible*',
    '',
    `🇪🇺 Europa: *${counts.europa}*`,
    `🌎 América del Sur: *${counts.america_sur}*`,
    `🌎 América del Norte: *${counts.america_norte}*`,
    `🌍 Otros continentes: *${counts.otros}*`
  ].join('\n');
}

function buildActivityText() {
  const db = readDb();
  const items = (db.activityLogs || []).slice(-15).reverse();

  return [
    '🧾 *Registrador de actividad*',
    '',
    ...(items.length
      ? items.map((item, i) => {
          const who =
            item.telegramId ||
            item.targetTelegramId ||
            item.invitedUserId ||
            '-';

          return `${i + 1}\\. ${escapeMd(item.type || '')} \\| user ${escapeMd(String(who))} \\| ${escapeMd(item.createdAt || '')}`;
        })
      : ['Sin actividad registrada'])
  ].join('\n');
}

// NUEVA FUNCIÓN PARA LAS ESTADÍSTICAS AVANZADAS (Opción 4)
function buildStatsText() {
  const db = readDb();
  const accountsDb = readAccountsDb();

  const users = Object.values(db.users);
  const totalUsers = users.length;

  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const activeUsers = users.filter(u => u.lastSeenAt && new Date(u.lastSeenAt) >= sevenDaysAgo).length;

  const deliveryLogs = db.deliveryLogs || [];
  const todayStr = now.toISOString().slice(0, 10);
  
  const deliveredToday = deliveryLogs.filter(log => log.createdAt && log.createdAt.startsWith(todayStr) && log.mode !== 'owner_preview').length;
  const deliveredWeek = deliveryLogs.filter(log => log.createdAt && new Date(log.createdAt) >= sevenDaysAgo && log.mode !== 'owner_preview').length;

  const purchaseRequests = db.purchaseRequests || [];
  let totalPenEarned = 0;
  let totalUsdEarned = 0;

  for (const req of purchaseRequests) {
    totalPenEarned += Number(req.totalPen || 0);
    totalUsdEarned += Number(req.totalUsd || 0);
  }

  const availableStock = accountsDb.accounts.filter(a => a.status === 'available').length;
  const usedStock = accountsDb.accounts.filter(a => a.status === 'used').length;

  return [
    '📊 *Estadísticas Avanzadas del Sistema*',
    '',
    `👥 Total de usuarios: *${totalUsers}*`,
    `🟢 Usuarios activos \\(últimos 7 días\\): *${activeUsers}*`,
    '',
    `📦 Stock disponible: *${availableStock}*`,
    `🗂️ Cuentas ya utilizadas: *${usedStock}*`,
    '',
    `📈 Cuentas entregadas hoy: *${deliveredToday}*`,
    `📈 Cuentas entregadas esta semana: *${deliveredWeek}*`,
    '',
    `💵 Ingresos estimados \\(Solicitudes\\):`,
    `  • PEN: *S/ ${escapeMd(money(totalPenEarned))}*`,
    `  • USD: *\\$${escapeMd(money(totalUsdEarned))}*`
  ].join('\n');
}

async function safeAnswerCallback(queryId, text = null) {
  try {
    if (text) {
      await bot.answerCallbackQuery(queryId, { text });
    } else {
      await bot.answerCallbackQuery(queryId);
    }
  } catch (_) {}
}

async function safeEditMessage(chatId, messageId, text, options = {}, queryId = null) {
  try {
    return await bot.editMessageText(text, {
      chat_id: chatId,
      message_id: messageId,
      ...options
    });
  } catch (error) {
    const desc = error?.response?.body?.description || error?.message || '';

    if (desc.includes('message is not modified')) {
      if (queryId) {
        await safeAnswerCallback(queryId, 'Ya estás en esta sección.');
      }
      return null;
    }

    throw error;
  }
}

async function sendHome(chatId, from, messageId = null, queryId = null) {
  const result = getOrCreateUser(from);
  const user = result.user;
  const text = getHomeText(user);
  const options = getMainMenu(user);

  if (messageId) {
    return safeEditMessage(chatId, messageId, text, options, queryId);
  }

  return bot.sendMessage(chatId, text, options);
}

bot.onText(/^\/terminos$/i, async (msg) => {
  await bot.sendMessage(msg.chat.id, getTermsText(), { 
    parse_mode: 'MarkdownV2' 
  });
});

bot.onText(/^\/start(?:\s+(.+))?$/, async (msg, match) => {
  const payload = match?.[1] ? String(match[1]).trim() : '';
  const { user, isNew } = getOrCreateUser(msg.from);

  if (isNew) {
    addActivityLog({
      type: 'register',
      telegramId: user.telegramId,
      firstName: user.firstName,
      username: user.username
    });

    await notifyOwnerEvent('Nuevo usuario registrado', [
      `👤 Nombre: ${escapeMd(user.firstName || 'Usuario')}`,
      `🆔 ID: ${user.telegramId}`,
      `🔗 Username: @${escapeMd(user.username || 'sin_username')}`
    ]);
  }

  if (isNew && payload) {
    await processReferral(user, payload);
  }

  await sendHome(msg.chat.id, msg.from);
});

bot.onText(/^\/menu$/, async (msg) => {
  await sendHome(msg.chat.id, msg.from);
});

bot.onText(/^\/id$/, async (msg) => {
  const { user } = getOrCreateUser(msg.from);
  await bot.sendMessage(
    msg.chat.id,
    `🆔 Tu ID de Telegram es: \`${user.telegramId}\``,
    { parse_mode: 'MarkdownV2' }
  );
});

bot.onText(/^\/crearcode\s+(\S+)\s+(\d+)\s+(\d+)$/i, async (msg, match) => {
  const { user } = getOrCreateUser(msg.from);

  if (!user.isOwner) {
    return bot.sendMessage(msg.chat.id, '❌ No autorizado.');
  }

  const code = match[1].toUpperCase();
  const tokens = Number(match[2]);
  const uses = Number(match[3]);

  const db = readDb();

  if (db.giftCodes.find(c => c.code === code)) {
    return bot.sendMessage(msg.chat.id, '❌ Ese código ya existe.');
  }

  db.giftCodes.push({
    code,
    tokens,
    uses,
    usedBy: [],
    createdAt: new Date().toISOString()
  });

  writeDb(db);

  bot.sendMessage(
    msg.chat.id,
    `✅ Código creado\n\n🔑 ${code}\n🪙 ${tokens} tokens\n👥 ${uses} usos`
  );
});

bot.onText(/^\/code\s+(\S+)$/i, async (msg, match) => {
  const { user } = getOrCreateUser(msg.from);

  const code = match[1].toUpperCase();

  const db = readDb();

  const gift = db.giftCodes.find(
    c => c.code === code
  );

  if (!gift) {
    return bot.sendMessage(msg.chat.id, '❌ Código inválido.');
  }

  if (gift.usedBy.includes(user.telegramId)) {
    return bot.sendMessage(msg.chat.id, '❌ Ya usaste este código.');
  }

  if (gift.usedBy.length >= gift.uses) {
    return bot.sendMessage(msg.chat.id, '❌ Código agotado.');
  }

  gift.usedBy.push(user.telegramId);

  if (!ownerHasInfiniteTokens(user.telegramId)) {
    user.balance += gift.tokens;
    saveUser(user);
  }

  writeDb(db);

  bot.sendMessage(
    msg.chat.id,
    `🎉 Código canjeado\n\n🪙 +${gift.tokens} tokens\n💰 Balance: ${displayBalance(getUserById(user.telegramId))}`
  );
});

bot.onText(/^\/avisocode\s+(\S+)$/i, async (msg, match) => {
  const { user } = getOrCreateUser(msg.from);

  if (!user.isOwner) {
    return;
  }

  const code = match[1].toUpperCase();

  const db = readDb();

  const gift = db.giftCodes.find(
    c => c.code === code
  );

  if (!gift) {
    return bot.sendMessage(
      msg.chat.id,
      '❌ Código no encontrado.'
    );
  }

  const texto = [
    '🎁 *REGALO DISPONIBLE*',
    '',
    `🔑 Código: *${escapeMd(gift.code)}*`,
    `🪙 Recompensa: *${gift.tokens} tokens*`,
    '',
    `Usa: /code ${gift.code}`
  ].join('\n');

  for (const target of Object.values(db.users)) {
    try {
      await bot.sendMessage(
        target.telegramId,
        texto,
        { parse_mode: 'MarkdownV2' }
      );
    } catch (_) {}
  }

  bot.sendMessage(msg.chat.id, '✅ Aviso enviado.');
});

bot.onText(/^\/aviso\s+([\s\S]+)$/i, async (msg, match) => {
  const { user } = getOrCreateUser(msg.from);

  if (!user.isOwner) {
    return bot.sendMessage(msg.chat.id, '❌ No autorizado.');
  }

  const anuncio = match[1].trim();

  const db = readDb();
  const users = Object.values(db.users);

  let enviados = 0;
  let errores = 0;

  const texto = [
    '📢 *ANUNCIO OFICIAL*',
    '',
    escapeMd(anuncio)
  ].join('\n');

  for (const target of users) {
    try {
      await bot.sendMessage(
        target.telegramId,
        texto,
        { parse_mode: 'MarkdownV2' }
      );

      enviados++;
      await new Promise(r => setTimeout(r, 50));
    } catch (err) {
      errores++;
    }
  }

  await bot.sendMessage(
    msg.chat.id,
    `✅ Aviso enviado.\n\n👥 Enviados: ${enviados}\n❌ Errores: ${errores}`
  );
});

bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const messageId = query.message.message_id;
  const { user } = getOrCreateUser(query.from);
  const data = query.data;

  try {
    if (data === 'back_home' || data === 'refresh_home') {
      await sendHome(chatId, query.from, messageId, query.id);
      await safeAnswerCallback(query.id);
    }

    else if (data === 'report_issue') {
      sessions.set(String(user.telegramId), { step: 'await_report' });

      await safeEditMessage(
        chatId,
        messageId,
        '📢 *Reportar Problema*\n\nDescribe detalladamente el inconveniente que estás presentando\\. El administrador recibirá tu reporte y lo revisará a la brevedad\\.\n\n_Escribe tu mensaje ahora:_',
        {
          parse_mode: 'MarkdownV2',
          reply_markup: {
            inline_keyboard: [[{ text: '⬅️ Cancelar', callback_data: 'back_home' }]]
          }
        },
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'terms_conditions') {
      await safeEditMessage(
        chatId,
        messageId,
        getTermsText(),
        getBackMenu(), 
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'faq_main') {
      await safeEditMessage(
        chatId,
        messageId,
        '❓ *Centro de Ayuda y Preguntas Frecuentes*\n\nSelecciona una categoría para ver la información detallada:',
        getFaqMenu(),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'faq_cookie' || data === 'faq_links' || data === 'faq_tokens') {
      const topic = data.replace('faq_', '');
      const text = getFaqAnswer(topic);
      await safeEditMessage(
        chatId,
        messageId,
        text,
        {
          parse_mode: 'MarkdownV2',
          reply_markup: {
            inline_keyboard: [
              [{ text: '⬅️ Volver a Ayuda', callback_data: 'faq_main' }]
            ]
          }
        },
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'my_profile') {
      await safeEditMessage(
        chatId,
        messageId,
        getProfileText(user),
        getBackMenu(),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'my_balance') {
      await safeEditMessage(
        chatId,
        messageId,
        [
          '🪙 *Mi balance*',
          '',
          `Usuario: *${escapeMd(user.firstName || 'Usuario')}*`,
          `ID: \`${user.telegramId}\``,
          `Balance actual: *${displayBalance(user)} tokens*`
        ].join('\n'),
        getBackMenu(),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'buy_tokens') {
      sessions.set(String(user.telegramId), { step: 'await_buy_amount' });

      await safeEditMessage(
        chatId,
        messageId,
        [
          '🪙 *Comprar Tokens*',
          '',
          `Precio actual: *S/ ${escapeMd(money(TOKEN_PRICE_PEN))}* por token\\.`,
          'Escribe cuántos tokens quieres comprar\\.',
          'Ejemplo: `5`'
        ].join('\n'),
        {
          parse_mode: 'MarkdownV2',
          reply_markup: {
            inline_keyboard: [[{ text: '⬅️ Volver al menú', callback_data: 'back_home' }]]
          }
        },
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'redeem_tokens') {
      sessions.set(String(user.telegramId), { step: 'await_redeem_amount' });

      await safeEditMessage(
        chatId,
        messageId,
        [
          '🎁 *Canjear Tokens*',
          '',
          `Tu balance actual es de *${ownerHasInfiniteTokens(user.telegramId) ? '∞' : user.balance} tokens*\\.`,
          'Escribe cuántos tokens quieres canjear\\.',
          'Ejemplo: `2`'
        ].join('\n'),
        {
          parse_mode: 'MarkdownV2',
          reply_markup: {
            inline_keyboard: [[{ text: '⬅️ Volver al menú', callback_data: 'back_home' }]]
          }
        },
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'generate_link') {
      if (user.isOwner) {
        await safeEditMessage(
          chatId,
          messageId,
          '🌍 *Elige una región para inspeccionar:*',
          getRegionsMenu(),
          query.id
        );
        await safeAnswerCallback(query.id);
      } else {
        const cost = Number(ACCOUNT_COST_TOKENS);

        if (user.balance < cost) {
          await safeEditMessage(
            chatId,
            messageId,
            `❌ No tienes suficientes tokens\\.\n\nNecesitas *${cost}* token\\(s\\) para generar una cuenta y tu balance actual es *${user.balance}*\\.`,
            {
              parse_mode: 'MarkdownV2',
              reply_markup: {
                inline_keyboard: [
                  [{ text: '🪙 Comprar Tokens', callback_data: 'buy_tokens' }],
                  [{ text: '⬅️ Menú', callback_data: 'back_home' }]
                ]
              }
            },
            query.id
          );
          await safeAnswerCallback(query.id);
          return;
        }

        const accountsDb = readAccountsDb();
        const availableAccount = accountsDb.accounts.find(a => a.status === 'available');

        if (!availableAccount) {
          await safeEditMessage(
            chatId,
            messageId,
            '❌ No hay cuentas disponibles en este momento\\. Reintenta más tarde\\.',
            getBackMenu(),
            query.id
          );
          await safeAnswerCallback(query.id);
          return;
        }

        user.balance -= cost;
        saveUser(user);

        const consumed = consumeAccount(availableAccount.id, user.telegramId);

        if (!consumed) {
          user.balance += cost;
          saveUser(user);

          await safeEditMessage(
            chatId,
            messageId,
            '❌ No se pudo apartar la cuenta\\. Intenta otra vez\\.',
            getBackMenu(),
            query.id
          );
          await safeAnswerCallback(query.id);
          return;
        }

        const userDeliveryText = [
          '✅ *Cuenta generada correctamente*',
          '',
          formatAccountMessage(consumed),
          '',
          `🪙 Se descontó *${cost}* token\\(s\\)\\.`,
          `🪙 Nuevo balance: *${user.balance} tokens*`
        ].join('\n');

        const regionKey = accountRegion(consumed);

        logDelivery({
          telegramId: user.telegramId,
          region: regionKey,
          country: accountCountryName(consumed),
          countryCode: accountCountryCode(consumed),
          accountId: consumed.id,
          mode: 'user'
        });

        await safeEditMessage(
          chatId,
          messageId,
          userDeliveryText,
          {
            parse_mode: 'MarkdownV2',
            reply_markup: {
              inline_keyboard: [[{ text: '⬅️ Volver al menú', callback_data: 'back_home' }]]
            }
          },
          query.id
        );

        const ownerNotice = [
          '📨 *Cuenta entregada a usuario*',
          '',
          `👤 Usuario: ${escapeMd(user.firstName || 'Usuario')}`,
          `🆔 ID: ${user.telegramId}`,
          `🔗 Username: @${escapeMd(user.username || 'sin_username')}`,
          `🌍 Región: ${escapeMd(REGIONS[regionKey] || regionKey)}`,
          `🏳️ País: ${escapeMd(accountCountryName(consumed) || '')}`,
          `🏳️ Código: ${escapeMd(accountCountryCode(consumed) || '')}`,
          `🪪 Cuenta ID: ${escapeMd(String(consumed.id))}`,
          '',
          formatAccountMessage(consumed)
        ].join('\n');

        await notifyOwner(ownerNotice);
        await safeAnswerCallback(query.id);
      }
    }

    else if (data.startsWith('region|')) {
      const [, regionKey] = data.split('|');
      await safeEditMessage(
        chatId,
        messageId,
        `🏳️ *Elige un país de ${escapeMd(REGIONS[regionKey] || regionKey)}*`,
        buildCountriesMenu(regionKey),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data.startsWith('country|')) {
      const [, regionKey, countryCodeOrName] = data.split('|');
      const account = getFirstAvailableAccount(regionKey, countryCodeOrName);

      if (!account) {
        await safeEditMessage(
          chatId,
          messageId,
          '❌ No hay cuentas disponibles en este país/región actualmente\\.',
          getBackMenu('generate_link', '⬅️ Regiones'),
          query.id
        );
        await safeAnswerCallback(query.id);
        return;
      }

      if (user.isOwner) {
        const ownerPreviewText = [
          '🛡️ *Vista owner*',
          '',
          'Esta cuenta fue generada solo para visualizar\\.',
          'No se borró ni se consumió de la base\\.',
          '',
          formatAccountMessage(account)
        ].join('\n');

        logDelivery({
          telegramId: user.telegramId,
          region: regionKey,
          country: accountCountryName(account),
          countryCode: accountCountryCode(account),
          accountId: account.id,
          mode: 'owner_preview'
        });

        await safeEditMessage(
          chatId,
          messageId,
          ownerPreviewText,
          getBackMenu('generate_link', '⬅️ Regiones'),
          query.id
        );
        await safeAnswerCallback(query.id);
      } else {
        const cost = Number(ACCOUNT_COST_TOKENS);

        if (user.balance < cost) {
          await safeEditMessage(
            chatId,
            messageId,
            `❌ No tienes suficientes tokens\\.\n\nNecesitas *${cost}* token\\(s\\) para generar una cuenta y tu balance actual es *${user.balance}*\\.`,
            {
              parse_mode: 'MarkdownV2',
              reply_markup: {
                inline_keyboard: [
                  [{ text: '🪙 Comprar Tokens', callback_data: 'buy_tokens' }],
                  [{ text: '⬅️ Menú', callback_data: 'back_home' }]
                ]
              }
            },
            query.id
          );
          await safeAnswerCallback(query.id);
          return;
        }

        user.balance -= cost;
        saveUser(user);

        const consumed = consumeAccount(account.id, user.telegramId);

        if (!consumed) {
          user.balance += cost;
          saveUser(user);

          await safeEditMessage(
            chatId,
            messageId,
            '❌ No se pudo apartar la cuenta\\. Intenta otra vez\\.',
            getBackMenu('generate_link', '⬅️ Regiones'),
            query.id
          );
          await safeAnswerCallback(query.id);
          return;
        }

        const userDeliveryText = [
          '✅ *Cuenta generada correctamente*',
          '',
          formatAccountMessage(consumed),
          '',
          `🪙 Se descontó *${cost}* token\\(s\\)\\.`,
          `🪙 Nuevo balance: *${user.balance} tokens*`
        ].join('\n');

        logDelivery({
          telegramId: user.telegramId,
          region: regionKey,
          country: accountCountryName(consumed),
          countryCode: accountCountryCode(consumed),
          accountId: consumed.id,
          mode: 'user'
        });

        await safeEditMessage(
          chatId,
          messageId,
          userDeliveryText,
          {
            parse_mode: 'MarkdownV2',
            reply_markup: {
              inline_keyboard: [[{ text: '⬅️ Volver al menú', callback_data: 'back_home' }]]
            }
          },
          query.id
        );

        const ownerNotice = [
          '📨 *Cuenta entregada a usuario*',
          '',
          `👤 Usuario: ${escapeMd(user.firstName || 'Usuario')}`,
          `🆔 ID: ${user.telegramId}`,
          `🔗 Username: @${escapeMd(user.username || 'sin_username')}`,
          `🌍 Región: ${escapeMd(REGIONS[regionKey] || regionKey)}`,
          `🏳️ País: ${escapeMd(accountCountryName(consumed) || '')}`,
          `🏳️ Código: ${escapeMd(accountCountryCode(consumed) || '')}`,
          `🪪 Cuenta ID: ${escapeMd(String(consumed.id))}`,
          '',
          formatAccountMessage(consumed)
        ].join('\n');

        await notifyOwner(ownerNotice);
        await safeAnswerCallback(query.id);
      }
    }

    else if (data === 'owner_panel') {
      if (!user.isOwner) {
        await safeAnswerCallback(query.id, 'No autorizado.');
        return;
      }

      await safeEditMessage(
        chatId,
        messageId,
        '🛡️ *Panel de Control Owner*\n\nSelecciona una de las opciones del panel:',
        getOwnerMenu(),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'owner_give_tokens') {
      if (!user.isOwner) {
        await safeAnswerCallback(query.id, 'No autorizado.');
        return;
      }

      sessions.set(String(user.telegramId), { step: 'await_give_tokens' });

      await safeEditMessage(
        chatId,
        messageId,
        [
          '➕ *Dar Tokens a Usuario*',
          '',
          'Envía los datos en este formato:',
          '`<ID_USUARIO> <CANTIDAD>`',
          '',
          'Ejemplo:',
          '`123456789 10`'
        ].join('\n'),
        getBackMenu('owner_panel', '⬅️ Panel Owner'),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'owner_requests') {
      if (!user.isOwner) return safeAnswerCallback(query.id, 'No autorizado.');

      await safeEditMessage(
        chatId,
        messageId,
        buildRequestsText(),
        getBackMenu('owner_panel', '⬅️ Panel Owner'),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'owner_users') {
      if (!user.isOwner) return safeAnswerCallback(query.id, 'No autorizado.');

      await safeEditMessage(
        chatId,
        messageId,
        buildUsersText(),
        getBackMenu('owner_panel', '⬅️ Panel Owner'),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'owner_stock') {
      if (!user.isOwner) return safeAnswerCallback(query.id, 'No autorizado.');

      await safeEditMessage(
        chatId,
        messageId,
        buildStockText(),
        getBackMenu('owner_panel', '⬅️ Panel Owner'),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    else if (data === 'owner_activity') {
      if (!user.isOwner) return safeAnswerCallback(query.id, 'No autorizado.');

      await safeEditMessage(
        chatId,
        messageId,
        buildActivityText(),
        getBackMenu('owner_panel', '⬅️ Panel Owner'),
        query.id
      );
      await safeAnswerCallback(query.id);
    }

    // MANEJADOR PARA ESTADÍSTICAS AVANZADAS (Opción 4)
    else if (data === 'owner_stats') {
      if (!user.isOwner) return safeAnswerCallback(query.id, 'No autorizado.');

      await safeEditMessage(
        chatId,
        messageId,
        buildStatsText(),
        getBackMenu('owner_panel', '⬅️ Panel Owner'),
        query.id
      );
      await safeAnswerCallback(query.id);
    }
  } catch (error) {
    console.error('Error en callback_query:', error);
  }
});

bot.on('message', async (msg) => {
  if (!msg.text || msg.text.startsWith('/')) return;

  const { user } = getOrCreateUser(msg.from);
  const session = sessions.get(String(user.telegramId));

  if (!session) return;

  const input = msg.text.trim();

  if (session.step === 'await_report') {
    sessions.delete(String(user.telegramId));
    const reportText = input;

    await bot.sendMessage(
      msg.chat.id,
      '✅ *Reporte enviado exitosamente\\.*\n\nEl administrador ha recibido tu mensaje y lo revisará pronto\\.',
      { parse_mode: 'MarkdownV2' }
    );

    await notifyOwnerEvent('Nuevo Reporte Recibido', [
      `👤 Usuario: ${escapeMd(user.firstName || 'Usuario')}`,
      `🆔 ID: ${user.telegramId}`,
      `🔗 Username: @${escapeMd(user.username || 'sin_username')}`,
      '',
      '*Mensaje:*',
      `> ${escapeMd(reportText)}`
    ]);

    return;
  }

  if (session.step === 'await_buy_amount') {
    const amount = parseInt(input, 10);

    if (isNaN(amount) || amount <= 0) {
      return bot.sendMessage(
        msg.chat.id,
        '❌ Ingresa una cantidad válida de tokens.'
      );
    }

    sessions.delete(String(user.telegramId));

    const totalPen = money(amount * Number(TOKEN_PRICE_PEN));
    const totalUsd = money(amount * Number(TOKEN_PRICE_USD));

    addPurchaseRequest({
      telegramId: user.telegramId,
      amount,
      totalPen,
      totalUsd,
      status: 'pending'
    });

    addActivityLog({
      type: 'buy_request',
      telegramId: user.telegramId,
      amount,
      totalPen,
      totalUsd
    });

    await bot.sendMessage(
      msg.chat.id,
      [
        '✅ <b>Solicitud registrada</b>',
        '',
        `Tokens deseados: <b>${amount}</b>`,
        `Total PEN: <b>S/ ${totalPen}</b>`,
        `Total USD: <b>$${totalUsd}</b>`,
        '',
        'El administrador revisará tu solicitud para procesar la entrega.'
      ].join('\n'),
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: '⬅️ Menú', callback_data: 'back_home' }]]
        }
      }
    );

    await notifyOwnerEvent('Nueva solicitud de compra', [
      `👤 Usuario: ${escapeMd(user.firstName || 'Usuario')}`,
      `🆔 ID: ${user.telegramId}`,
      `🔗 Username: @${escapeMd(user.username || 'sin_username')}`,
      `🪙 Tokens: *${amount}*`,
      `💵 Total PEN: *S/ ${escapeMd(totalPen)}*`,
      `💵 Total USD: *$${escapeMd(totalUsd)}*`
    ]);

    return;
  }

  if (session.step === 'await_redeem_amount') {
    const amount = parseInt(input, 10);

    if (isNaN(amount) || amount <= 0) {
      return bot.sendMessage(
        msg.chat.id,
        '❌ Ingresa una cantidad válida de tokens.'
      );
    }

    if (!ownerHasInfiniteTokens(user.telegramId) && user.balance < amount) {
      return bot.sendMessage(
        msg.chat.id,
        '❌ No tienes suficiente balance de tokens.'
      );
    }

    sessions.delete(String(user.telegramId));

    addRedeemRequest({
      telegramId: user.telegramId,
      amount,
      status: 'pending'
    });

    addActivityLog({
      type: 'redeem_request',
      telegramId: user.telegramId,
      amount
    });

    await bot.sendMessage(
      msg.chat.id,
      [
        '✅ *Solicitud de canje enviada*',
        '',
        `Tokens a canjear: *${amount}*`,
        'El administrador procesará tu requerimiento.'
      ].join('\n'),
      {
        parse_mode: 'MarkdownV2',
        reply_markup: {
          inline_keyboard: [[{ text: '⬅️ Menú', callback_data: 'back_home' }]]
        }
      }
    );

    await notifyOwnerEvent('Nueva solicitud de canje', [
      `👤 Usuario: ${escapeMd(user.firstName || 'Usuario')}`,
      `🆔 ID: ${user.telegramId}`,
      `🔗 Username: @${escapeMd(user.username || 'sin_username')}`,
      `🪙 Tokens: *${amount}*`
    ]);

    return;
  }

  if (session.step === 'await_give_tokens') {
    if (!user.isOwner) {
      sessions.delete(String(user.telegramId));
      return;
    }

    const parts = input.split(/\s+/);
    const targetId = parts[0];
    const amount = parseInt(parts[1], 10);

    if (!targetId || isNaN(amount) || amount <= 0) {
      return bot.sendMessage(
        msg.chat.id,
        '❌ Formato incorrecto. Usa: `<ID_USUARIO> <CANTIDAD>`',
        { parse_mode: 'MarkdownV2' }
      );
    }

    const targetUser = getUserById(targetId);

    if (!targetUser) {
      return bot.sendMessage(
        msg.chat.id,
        '❌ Usuario no encontrado en la base de datos.'
      );
    }

    sessions.delete(String(user.telegramId));

    if (!ownerHasInfiniteTokens(targetUser.telegramId)) {
      targetUser.balance += amount;
      saveUser(targetUser);
    }

    addGrantLog({
      ownerId: user.telegramId,
      targetTelegramId: targetUser.telegramId,
      amount
    });

    addActivityLog({
      type: 'give_tokens',
      ownerId: user.telegramId,
      targetTelegramId: targetUser.telegramId,
      amount
    });

    await bot.sendMessage(
      msg.chat.id,
      `✅ Se agregaron *${amount}* token\\(s\\) al usuario \`${targetUser.telegramId}\`\\.`,
      {
        parse_mode: 'MarkdownV2',
        reply_markup: {
          inline_keyboard: [[{ text: '⬅️ Panel Owner', callback_data: 'owner_panel' }]]
        }
      }
    );

    try {
      await bot.sendMessage(
        targetUser.telegramId,
        `🎉 ¡Un administrador te ha acreditado *${amount}* token(s)!\n🪙 Nuevo balance: *${displayBalance(targetUser)} tokens*`,
        { parse_mode: 'MarkdownV2' }
      );
    } catch (_) {}
  }
});