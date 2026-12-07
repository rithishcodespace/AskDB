import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  user: null,
  token: null,
  isAuthenticated: false,
  loading: false,
  error: null
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setUser: (state, action) => {
      state.user = action.payload;
      state.isAuthenticated = !!action.payload;
      state.error = null;
      if (action.payload) {
        try {
          localStorage.setItem('askdb_user', JSON.stringify(action.payload));
        } catch { /* ignore storage errors */ }
      } else {
        try {
          localStorage.removeItem('askdb_user');
        } catch { /* ignore storage errors */ }
      }
    },
    setAuthToken: (state, action) => {
      state.token = action.payload || null;
      if (action.payload) {
        try {
          localStorage.setItem('askdb_token', action.payload);
        } catch { /* ignore storage errors */ }
      } else {
        try {
          localStorage.removeItem('askdb_token');
        } catch { /* ignore storage errors */ }
      }
    },
    clearUser: (state) => {
      state.user = null;
      state.token = null;
      state.isAuthenticated = false;
      state.error = null;
      try {
        localStorage.removeItem('askdb_user');
        localStorage.removeItem('askdb_token');
      } catch { /* ignore storage errors */ }
    },
    setAuthLoading: (state, action) => {
      state.loading = action.payload;
    },
    setAuthError: (state, action) => {
      state.error = action.payload;
    }
  }
});

export const { setUser, setAuthToken, clearUser, setAuthLoading, setAuthError } = authSlice.actions;
export default authSlice.reducer;
