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
import storage from 'redux-persist/lib/storage';
import authReducer from './authSlice';

// Redux Persist configuration
const persistConfig = {
  key: 'root',
  version: 1,
  storage,
  whitelist: ['auth']
};

const appReducer = combineReducers({
  auth: authReducer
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
    localStorage.removeItem('persist:root');
    localStorage.removeItem('askdb_user');
  } catch (err) {
    console.warn('Error purging persisted state:', err);
  }
};

export default store;
