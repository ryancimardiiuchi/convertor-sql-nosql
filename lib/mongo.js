import mongoose from 'mongoose';
import { getConfig } from './config.js';

let connKey = '';

export function friendlyError(e) {
  const msg = String(e?.message || e);
  if (/ECONNREFUSED|Server selection timed out|ENOTFOUND/i.test(msg)) {
    return 'Não foi possível conectar ao MongoDB. Ele está ligado e a URI está correta?';
  }
  if (/Authentication failed|bad auth/i.test(msg)) return 'Usuário ou senha do MongoDB incorretos.';
  return msg;
}

export async function connect() {
  const c = getConfig().mongo;
  const key = JSON.stringify(c);
  if (mongoose.connection.readyState === 1 && key === connKey) return;
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  await mongoose.connect(c.uri, { dbName: c.database, serverSelectionTimeoutMS: 4000 });
  connKey = key;
}

export async function testConnection(c = getConfig().mongo) {
  let conn;
  try {
    conn = await mongoose.createConnection(c.uri, { dbName: c.database, serverSelectionTimeoutMS: 4000 }).asPromise();
    await conn.db.admin().ping();
    return { ok: true, message: `Conectado ao MongoDB (banco "${c.database}")` };
  } catch (e) {
    return { ok: false, message: friendlyError(e) };
  } finally {
    await conn?.close().catch(() => {});
  }
}

const col = (name) => mongoose.connection.db.collection(name);

export async function dropCollections(names) {
  for (const n of names) {
    try {
      await col(n).drop();
    } catch (e) {
      if (e.code !== 26 && !/ns not found/i.test(e.message)) throw e;
    }
  }
}

export async function writeDocs(name, docs) {
  if (!docs.length) return;
  if (docs.every((d) => d._id !== undefined)) {
    await col(name).bulkWrite(
      docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })),
      { ordered: false },
    );
  } else {
    await col(name).insertMany(docs, { ordered: false });
  }
}

export const countDocs = (name) => col(name).countDocuments({});

export async function countNested(name, pathKeys) {
  const pipeline = [];
  let prefix = '';
  for (const k of pathKeys) {
    prefix = prefix ? `${prefix}.${k}` : k;
    pipeline.push({ $unwind: `$${prefix}` });
  }
  pipeline.push({ $count: 'n' });
  const r = await col(name).aggregate(pipeline).toArray();
  return r[0]?.n || 0;
}

export async function listCollections() {
  const list = await mongoose.connection.db.listCollections().toArray();
  const out = [];
  for (const c of list) out.push({ name: c.name, count: await col(c.name).countDocuments({}) });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function findDocs(name, { limit = 5, skip = 0 } = {}) {
  const total = await col(name).countDocuments({});
  const docs = await col(name).find({}).sort({ _id: 1 }).skip(Number(skip)).limit(Number(limit)).toArray();
  return { total, docs };
}

export const findById = (name, id) => col(name).findOne({ _id: id });
export const aggregate = (name, pipeline) => col(name).aggregate(pipeline).toArray();
export const pushToArray = (name, id, key, value) => col(name).updateOne({ _id: id }, { $push: { [key]: value } });
export const insertOne = (name, doc) => col(name).insertOne(doc);
