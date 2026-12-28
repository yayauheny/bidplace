import { createContext } from 'react';

// Render-time binding: old callbacks retain their original API client.
export const SessionBindingContext = createContext<string | null>(null);
