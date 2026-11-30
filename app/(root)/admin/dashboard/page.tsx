
import { currentUser } from '@clerk/nextjs';
import AdminActions from '@/components/shared/AdminActions';

const AdminDashboard = async () => {
  const user = await currentUser();
  const isSuperAdmin = user?.publicMetadata?.role === 'superadmin';
  const isNormalAdmin = user?.publicMetadata?.role === 'admin';

  if (!isSuperAdmin && !isNormalAdmin) {
    return <div>You do not have access to this page.</div>;
  }

  return (
    <div className="mx-auto my-6 max-w-5xl px-4 sm:my-8 sm:px-6">
      <h1 className="mb-5 text-2xl font-bold text-primary-900 sm:text-3xl">
        管理员系统 / Admin dashboard
      </h1>
      <AdminActions isSuperAdmin={isSuperAdmin} />
    </div>
  );
};

export default AdminDashboard;
