import Icon from './Icon';

const GRADIENTS = {
  blue: 'from-blue-700 to-blue-500',
  green: 'from-green-700 to-green-500',
  orange: 'from-orange-600 to-orange-400',
  purple: 'from-violet-700 to-violet-500',
};

export default function StatCard({ color, icon, label, value }) {
  return (
    <div className={`flex items-center gap-3.5 rounded-xl bg-gradient-to-br p-4 text-white shadow-sm ${GRADIENTS[color]}`}>
      <Icon name={icon} className="h-10 w-10 shrink-0" />
      <div className="min-w-0">
        <div className="text-sm opacity-90">{label}</div>
        <div className="truncate text-2xl font-bold leading-tight">{value}</div>
      </div>
    </div>
  );
}

export function StatGrid({ children }) {
  return <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>;
}
