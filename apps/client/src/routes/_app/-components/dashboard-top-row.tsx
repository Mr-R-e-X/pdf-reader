import AccountMenu from "./account-menu";

type DashboardTopRowProps = {
  user: { name?: string | null; email: string };
  isAdmin: boolean;
};

/** Wordmark and the account menu. */
export default function DashboardTopRow({ user, isAdmin }: DashboardTopRowProps) {
  return (
    <div className="mb-8 flex items-center justify-between sm:mb-14">
      <span className="font-serif text-xl text-fg italic">margin</span>
      <AccountMenu user={user} isAdmin={isAdmin} />
    </div>
  );
}
