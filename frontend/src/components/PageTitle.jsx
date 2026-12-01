export default function PageTitle({ title, children }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-2xl font-bold">{title}</h2>
      {children}
    </div>
  );
}

export const Loading = () => <p className="py-7 text-center text-slate-500">Loading...</p>;
export const ErrorText = ({ children }) => <p className="py-7 text-center text-red-600">{children}</p>;
