import Link from 'next/link';
import { ArrowRight, CalendarDays, Flower2, ScanLine, Settings } from 'lucide-react';

const sections = [
  {
    title: '报到 / Check-in',
    icon: ScanLine,
    links: [{ href: '/admin/select-event', label: '记录出席 / Take attendance' }],
  },
  {
    title: '活动 / Events',
    icon: CalendarDays,
    links: [
      { href: '/profile', label: '我的活动 / My events' },
      { href: '/events/create', label: '创建活动 / Create event' },
      { href: '/admin/analytics', label: '数据分析 / Analytics' },
    ],
  },
  {
    title: '申请 / Applications',
    icon: Flower2,
    links: [
      { href: '/admin/refuge-registrations', label: '皈依报名 / Refuge registrations' },
      { href: '/admin/volunteers', label: '儿童佛学班义工 / Children’s class volunteers' },
      { href: '/admin/clapping-exercise-volunteers', label: '拍手操义工 / Clapping exercise volunteers' },
    ],
  },
  {
    title: '系统管理 / Administration',
    icon: Settings,
    links: [
      { href: '/admin/users', label: '管理用户 / Manage users' },
      { href: '/admin/always-add-users', label: '固定自动报名用户 / Always add users' },
      { href: '/admin/upload_orders', label: '上传订单 / Upload orders' },
    ],
  },
];

export default function AdminActions({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {(isSuperAdmin ? sections : sections.slice(0, 1)).map(({ title, icon: Icon, links }) => (
        <section key={title} className="rounded-2xl border border-primary-200 bg-white p-5">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-primary-900">
            <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-primary-700" />
            {title}
          </h2>
          <ul className="space-y-1">
            {links.map(({ href, label }, index) => (
              <li key={href}>
                <Link href={href} className={`flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-700 ${index === 0 ? 'bg-primary-700 text-white hover:bg-primary-800' : 'text-primary-800 hover:bg-primary-50'}`}>
                  {label}
                  <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
