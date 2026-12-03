import { configureStore, combineReducers } from '@reduxjs/toolkit';
import {
  persistStore,
  persistReducer,
  FLUSH,
  REHYDRATE,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER
} from 'redux-persist';
import authReducer from './authSlice';
import connectionReducer from './connectionSlice';
import schemaReducer from './schemaSlice';

// Robust cross-platform web storage engine compatible with Vite ESM & CommonJS
const createStorage = () => {
  if (typeof window !== 'undefined' && window.localStorage) {
    return {
      getItem: (key) => Promise.resolve(window.localStorage.getItem(key)),
      setItem: (key, value) => Promise.resolve(window.localStorage.setItem(key, value)),
      removeItem: (key) => Promise.resolve(window.localStorage.removeItem(key))
    };
  }
  return {
    getItem: () => Promise.resolve(null),
    setItem: () => Promise.resolve(),
    removeItem: () => Promise.resolve()
  };
};

const storage = createStorage();

// Redux Persist configuration
const persistConfig = {
  key: 'root',
  version: 1,
  storage,
  whitelist: ['auth', 'connection', 'schema']
};

const appReducer = combineReducers({
  auth: authReducer,
  connection: connectionReducer,
  schema: schemaReducer
});

// Root reducer with support for global reset on logout / purge
const rootReducer = (state, action) => {
  if (action.type === 'auth/clearUser' || action.type === 'auth/logout' || action.type === 'RESET_ALL') {
    state = undefined;
  }
  return appReducer(state, action);
};

const persistedReducer = persistReducer(persistConfig, rootReducer);

export const store = configureStore({
  reducer: persistedReducer,
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER]
      }
    })
});

export const persistor = persistStore(store);

/**
 * Cleanly purges all persisted Redux data from storage
 */
export const purgePersistedState = async () => {
  try {
    await persistor.purge();
    await persistor.flush();
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('persist:root');
      window.localStorage.removeItem('askdb_user');
      window.localStorage.removeItem('askdb_token');
      window.localStorage.removeItem('askdb_active_tab');
    }
  } catch (err) {
    console.warn('Error purging persisted state:', err);
  }
};

export default store;
