const STYLES = {
  green: 'bg-green-100 text-green-800', red: 'bg-red-100 text-red-800', yellow: 'bg-yellow-100 text-yellow-800',
  purple: 'bg-violet-100 text-violet-800', blue: 'bg-blue-100 text-blue-800', gray: 'bg-slate-100 text-slate-600',
};
const MAP = {
  Available: 'green', Reserved: 'purple', Rented: 'yellow',
  New: 'blue', Contacted: 'yellow', Qualified: 'purple', Converted: 'green', Lost: 'gray',
  Pending: 'yellow', Active: 'green', Ended: 'gray', Cancelled: 'red',
  Paid: 'green', 'Partially Paid': 'yellow', Unpaid: 'blue', Overdue: 'red',
  Sent: 'green', Logged: 'gray', Failed: 'red',
  Open: 'blue', 'In Progress': 'yellow', Resolved: 'green', Urgent: 'red', Normal: 'blue', Low: 'gray',
  Disabled: 'gray', None: 'gray',
  admin: 'blue', agent: 'gray',
};

export default function Badge({ value }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-md px-2.5 py-0.5 text-xs font-semibold ${STYLES[MAP[value] || 'gray']}`}>
      {value}
    </span>
  );
}
