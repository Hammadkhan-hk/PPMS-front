import { configureStore, createSlice } from '@reduxjs/toolkit';

// Placeholder UI slice to prevent empty reducer error
const uiSlice = createSlice({
  name: 'ui',
  initialState: {},
  reducers: {},
});

export const makeStore = () => {
  return configureStore({
    reducer: {
      ui: uiSlice.reducer,
    },
  });
};

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore['getState']>;
export type AppDispatch = AppStore['dispatch'];
