import { Console } from "@/components/console";
import { PendingApprovals } from "@/components/pending-approvals";
import { ResetButton } from "@/components/reset-button";

export default function Home() {
  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold">Agent console</h1>
          <p className="text-sm text-neutral-600">
            The agent can shop and prepare a checkout. It cannot pay without your signature.
          </p>
        </div>
        <ResetButton />
      </div>
      <Console />
      <PendingApprovals />
    </section>
  );
}
