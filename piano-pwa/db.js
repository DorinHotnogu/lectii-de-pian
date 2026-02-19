const DB_NAME = 'piano_studio_db';
const DB_VERSION = 1;

const STORES = {
  students: 'students',
  subscriptions: 'subscriptions',
  lessons: 'lessons',
  payments: 'payments',
};

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      // Students
      if (!db.objectStoreNames.contains(STORES.students)) {
        const s = db.createObjectStore(STORES.students, { keyPath: 'id' });
        s.createIndex('by_name', 'name', { unique: false });
        s.createIndex('by_createdAt', 'createdAt', { unique: false });
      }

      // Subscriptions
      if (!db.objectStoreNames.contains(STORES.subscriptions)) {
        const s = db.createObjectStore(STORES.subscriptions, { keyPath: 'id' });
        s.createIndex('by_student', 'studentId', { unique: false });
        s.createIndex('by_month', 'month', { unique: false });
        s.createIndex('by_student_month', ['studentId', 'month'], { unique: false });
      }

      // Lessons
      if (!db.objectStoreNames.contains(STORES.lessons)) {
        const s = db.createObjectStore(STORES.lessons, { keyPath: 'id' });
        s.createIndex('by_student', 'studentId', { unique: false });
        s.createIndex('by_startAt', 'startAt', { unique: false });
        s.createIndex('by_student_startAt', ['studentId', 'startAt'], { unique: false });
        s.createIndex('by_subscription', 'subscriptionId', { unique: false });
      }

      // Payments
      if (!db.objectStoreNames.contains(STORES.payments)) {
        const s = db.createObjectStore(STORES.payments, { keyPath: 'id' });
        s.createIndex('by_student', 'studentId', { unique: false });
        s.createIndex('by_paidAt', 'paidAt', { unique: false });
        s.createIndex('by_subscription', 'subscriptionId', { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, storeName, mode = 'readonly') {
  return db.transaction(storeName, mode).objectStore(storeName);
}

async function withDB(fn) {
  const db = await openDB();
  try { return await fn(db); }
  finally { db.close(); }
}

export const dbAPI = {
  STORES,

  async put(store, value) {
    return withDB(db => new Promise((resolve, reject) => {
      const req = tx(db, store, 'readwrite').put(value);
      req.onsuccess = () => resolve(value);
      req.onerror = () => reject(req.error);
    }));
  },

  async get(store, id) {
    return withDB(db => new Promise((resolve, reject) => {
      const req = tx(db, store, 'readonly').get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    }));
  },

  async del(store, id) {
    return withDB(db => new Promise((resolve, reject) => {
      const req = tx(db, store, 'readwrite').delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    }));
  },

  async all(store) {
    return withDB(db => new Promise((resolve, reject) => {
      const req = tx(db, store, 'readonly').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    }));
  },

  async whereIndex(store, indexName, key) {
    return withDB(db => new Promise((resolve, reject) => {
      const idx = tx(db, store, 'readonly').index(indexName);
      const req = idx.getAll(key);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    }));
  },

  async clearAll() {
    return withDB(async db => {
      for (const store of Object.values(STORES)) {
        await new Promise((resolve, reject) => {
          const req = tx(db, store, 'readwrite').clear();
          req.onsuccess = () => resolve(true);
          req.onerror = () => reject(req.error);
        });
      }
      return true;
    });
  },

  async exportJSON() {
    const data = {};
    for (const store of Object.values(STORES)) {
      data[store] = await this.all(store);
    }
    return {
      schema: 'piano-studio-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      data,
    };
  },

  async importJSON(payload, { merge = false } = {}) {
    if (!payload || payload.schema !== 'piano-studio-export' || !payload.data) {
      throw new Error('Fișier invalid.');
    }
    return withDB(async db => {
      const stores = Object.values(STORES);
      const run = (store, value) => new Promise((resolve, reject) => {
        const req = tx(db, store, 'readwrite').put(value);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });

      if (!merge) {
        for (const store of stores) {
          await new Promise((resolve, reject) => {
            const req = tx(db, store, 'readwrite').clear();
            req.onsuccess = () => resolve(true);
            req.onerror = () => reject(req.error);
          });
        }
      }

      for (const store of stores) {
        const arr = Array.isArray(payload.data[store]) ? payload.data[store] : [];
        for (const item of arr) await run(store, item);
      }
      return true;
    });
  }
};
