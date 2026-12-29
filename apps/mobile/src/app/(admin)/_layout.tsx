import { Stack } from 'expo-router';

import { ProtectedRoute } from '../../components/shared/protected-route';

export default function AdminLayout() {
  return (
    <ProtectedRoute ownerSegment="(admin)" requireAdmin>
      <Stack screenOptions={{ headerShown: false }} />
    </ProtectedRoute>
  );
}
