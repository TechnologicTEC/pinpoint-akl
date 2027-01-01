import { useState } from 'react';
import { createHashRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { routes } from './routes';

export function App() {
  const [router] = useState(() => createHashRouter(routes));
  return <RouterProvider router={router} />;
}
