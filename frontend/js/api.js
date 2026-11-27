/* ==========================================================================
   SecondServe Real-Time API Client & Cloud Firestore Sync Engine (Zero Seed)
   ========================================================================== */

function dispatchDatabaseUpdate(state) {
  window.dispatchEvent(new CustomEvent('secondserve:db-updated', { detail: state }));
}

const FirebaseBridge = {
  db: null,
  auth: null,
  ready: false,
  listening: false,

  init() {
    if (this.ready) return true;
    if (typeof firebase === 'undefined' || typeof FIREBASE_CONFIG === 'undefined') {
      return false;
    }
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      this.db = firebase.firestore();
      this.auth = firebase.auth();
      this.ready = true;
      this.startRealtimeListener();
      return true;
    } catch (err) {
      console.warn('Firebase init warning:', err.message);
      return false;
    }
  },

  startRealtimeListener() {
    if (this.listening || !this.db) return;
    this.listening = true;

    this.db.collection('secondserve_state').doc('live_db').onSnapshot(
      (snap) => {
        if (!snap.exists) return;
        const cloudData = snap.data();
        delete cloudData.updatedAt;
        const nextStr = JSON.stringify(cloudData);
        const prevStr = localStorage.getItem(APP_CONFIG.STORAGE_KEYS.DB_STATE);
        if (nextStr !== prevStr) {
          localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, nextStr);
          dispatchDatabaseUpdate(cloudData);
        }
      },
      (err) => console.warn('Firestore realtime listener warning:', err.message)
    );
  },

  async pushToCloud(state) {
    if (!this.init()) return false;
    try {
      const users = (state.users || []).map((user) => {
        const cloudUser = { ...user };
        delete cloudUser.password;
        return cloudUser;
      });
      await this.db.collection('secondserve_state').doc('live_db').set({
        ...state,
        users,
        updatedAt: new Date().toISOString()
      });

      const patients = (state.users || []).filter((u) => u.role === 'CUSTOMER');
      for (const p of patients) {
        await this.db.collection('patients').doc(String(p.id)).set({
          id: p.id,
          fullName: p.fullName,
          email: p.email,
          phone: p.phone || '',
          status: p.status || 'ACTIVE',
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }
      return true;
    } catch (err) {
      console.warn('Firestore sync warning:', err.message);
      return false;
    }
  },

  async pullFromCloud() {
    if (!this.init()) return null;
    try {
      const snap = await this.db.collection('secondserve_state').doc('live_db').get();
      if (snap.exists) {
        const cloudData = snap.data();
        delete cloudData.updatedAt;
        const nextStr = JSON.stringify(cloudData);
        const prevStr = localStorage.getItem(APP_CONFIG.STORAGE_KEYS.DB_STATE);
        if (nextStr !== prevStr) {
          localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, nextStr);
          dispatchDatabaseUpdate(cloudData);
        }
        return cloudData;
      }
    } catch (err) {
      console.warn('Firestore fetch warning:', err.message);
    }
    return null;
  }
};

const MockBackend = {
  async syncNow() {
    if (typeof FirebaseBridge !== 'undefined' && FirebaseBridge.init()) {
      await FirebaseBridge.pullFromCloud();
    }
    return this.init();
  },

  init() {
    FirebaseBridge.init();

    const existing = localStorage.getItem(APP_CONFIG.STORAGE_KEYS.DB_STATE);
    if (existing) {
      const state = JSON.parse(existing);
      if (!Object.prototype.hasOwnProperty.call(state, 'adminUserId')) {
        state.users = (state.users || []).filter((user) => user.role !== 'ADMIN');
        state.adminUserId = null;
        localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(state));
      }
      if (!state.platformExpenses) state.platformExpenses = [];
      if (!state.subscriptionPayments) state.subscriptionPayments = [];
      return state;
    }

    // The first admin is created once through the dedicated setup flow.
    const cleanState = {
      users: [],
      adminUserId: null,
      businesses: [],
      services: [],
      slots: [],
      bookings: [],
      waitlist: [],
      offers: [],
      notifications: [],
      complaints: [],
      platformExpenses: [],
      subscriptionPayments: []
    };

    localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(cleanState));
    return cleanState;
  },

  save(db) {
    localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(db));
    dispatchDatabaseUpdate(db);
    return FirebaseBridge.pushToCloud(db);
  },

  async resetToCleanDatabase() {
    const current = this.init();
    const admin = (current.users || []).find((user) => user.id === current.adminUserId && user.role === 'ADMIN');
    const clean = {
      users: admin ? [admin] : [],
      adminUserId: admin ? admin.id : null,
      businesses: [],
      services: [],
      slots: [],
      bookings: [],
      waitlist: [],
      offers: [],
      notifications: [],
      complaints: [],
      platformExpenses: [],
      subscriptionPayments: []
    };
    localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(clean));
    dispatchDatabaseUpdate(clean);
    await FirebaseBridge.pushToCloud(clean);
    return clean;
  }
};