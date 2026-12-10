import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'config.json');
const env = process.env;

function defaults() {
  return {
    mysql: {
      host: env.MYSQL_HOST || '127.0.0.1',
      port: Number(env.MYSQL_PORT || 3306),
      user: env.MYSQL_USER || 'root',
      password: env.MYSQL_PASSWORD || '',
      database: env.MYSQL_DATABASE || 'rotaviva',
    },
    mongo: {
      uri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
      database: env.MONGODB_DATABASE || 'rotaviva',
    },
  };
}

function readSaved() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

export function getConfig() {
  const d = defaults();
  const s = readSaved();
  return { mysql: { ...d.mysql, ...s.mysql }, mongo: { ...d.mongo, ...s.mongo } };
}

const maskUri = (uri) => uri.replace(/(\/\/[^:/@]+:)([^@]+)(@)/, '$1***$3');

export function getPublicConfig() {
  const c = getConfig();
  return {
    mysql: { ...c.mysql, password: '', hasPassword: Boolean(c.mysql.password) },
    mongo: { ...c.mongo, uri: maskUri(c.mongo.uri) },
  };
}

export function mergeIncoming(incoming = {}) {
  const current = getConfig();
  const my = { ...current.mysql, ...(incoming.mysql || {}) };
  if (!incoming.mysql || incoming.mysql.password === undefined || incoming.mysql.password === '') {
    my.password = current.mysql.password;
  }
  my.port = Number(my.port) || 3306;

  const mo = { ...current.mongo, ...(incoming.mongo || {}) };
  if (typeof mo.uri === 'string' && mo.uri.includes(':***@')) mo.uri = current.mongo.uri;
  return { mysql: my, mongo: mo };
}

export function saveConfig(incoming) {
  const merged = mergeIncoming(incoming);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(merged, null, 2));
  return merged;
}
