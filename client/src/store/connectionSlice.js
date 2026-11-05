import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  currentConnection: null, // Currently connected database object or null
  status: 'idle', // 'idle' | 'connecting' | 'connected' | 'error'
  error: null
};

const connectionSlice = createSlice({
  name: 'connection',
  initialState,
  reducers: {
    setConnectedConnection: (state, action) => {
      state.currentConnection = action.payload;
      state.status = action.payload ? 'connected' : 'idle';
      state.error = null;
    },
    clearConnectedConnection: (state) => {
      state.currentConnection = null;
      state.status = 'idle';
      state.error = null;
    },
    setConnectionStatus: (state, action) => {
      state.status = action.payload;
    },
    setConnectionError: (state, action) => {
      state.error = action.payload;
      state.status = 'error';
    }
  }
});

export const {
  setConnectedConnection,
  clearConnectedConnection,
  setConnectionStatus,
  setConnectionError
} = connectionSlice.actions;

export default connectionSlice.reducer;

