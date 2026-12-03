import { createSlice } from '@reduxjs/toolkit';

const initialState = {
  // Cached schema structures keyed by clean connection ID:
  // { [cleanConnId]: { tables: [], relationships: [], rawTables: [], rawRels: [], lastUpdated: number } }
  byConnectionId: {},
  loading: false,
  error: null,
  lastCronDate: null, // 'YYYY-MM-DD' of the last daily 12:00 execution
};

const schemaSlice = createSlice({
  name: 'schema',
  initialState,
  reducers: {
    setSchema: (state, action) => {
      const { connectionId, tables, relationships, rawTables, rawRels, isLive } = action.payload;
      if (connectionId !== undefined && connectionId !== null) {
        const cleanId = String(connectionId).replace(/^conn-/, '');
        state.byConnectionId[cleanId] = {
          tables: tables || [],
          relationships: relationships || [],
          rawTables: rawTables || [],
          rawRels: rawRels || [],
          isLive: isLive !== false,
          lastUpdated: Date.now(),
        };
        state.loading = false;
        state.error = null;
      }
    },
    clearSchema: (state, action) => {
      const connectionId = action.payload;
      if (connectionId !== undefined && connectionId !== null) {
        const cleanId = String(connectionId).replace(/^conn-/, '');
        delete state.byConnectionId[cleanId];
      } else {
        state.byConnectionId = {};
      }
    },
    setSchemaLoading: (state, action) => {
      state.loading = Boolean(action.payload);
      if (state.loading) {
        state.error = null;
      }
    },
    setSchemaError: (state, action) => {
      state.error = action.payload;
      state.loading = false;
    },
    setLastCronDate: (state, action) => {
      state.lastCronDate = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder.addCase('persist/REHYDRATE', (state) => {
      // Never resume a stale in-flight loading state after page reload
      state.loading = false;
      state.error = null;
    });
  },
});

export const {
  setSchema,
  clearSchema,
  setSchemaLoading,
  setSchemaError,
  setLastCronDate,
} = schemaSlice.actions;

export default schemaSlice.reducer;

