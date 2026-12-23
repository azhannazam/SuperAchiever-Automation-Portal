import { useState } from "react";
import { Link2, Loader2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { adminLinkAgent, adminUnlinkAgent } from "@/lib/accountLink";

/**
 * Admin tool: link an agent code to a login by email, for agents whose master
 * listing row has no email (or a different one). The agent must have signed up.
 */
export function AgentLinkCard() {
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<"link" | "unlink" | null>(null);

  const link = async () => {
    if (!code.trim() || !email.trim()) return toast.error("Enter both the agent code and the login email.");
    setBusy("link");
    let result = await adminLinkAgent(code, email);
    if (!result.ok && result.alreadyLinked) {
      if (window.confirm(`Agent ${code.trim().toUpperCase()} is already linked to another login. Move it to ${email.trim()}? ` +
          "The other login will lose access to this agent's data.")) {
        result = await adminLinkAgent(code, email, true);
      } else {
        result = { ok: false, message: `Not changed: ${code.trim().toUpperCase()} stays linked to its current login.` };
      }
    }
    setBusy(null);
    if (result.ok) {
      toast.success(`Linked ${result.agentCode} (${result.fullName ?? "agent"}) to ${email.trim()}.`);
      setCode("");
      setEmail("");
    } else toast.error(result.message ?? "Linking failed.");
  };

  const unlink = async () => {
    if (!code.trim()) return toast.error("Enter the agent code to unlink.");
    if (!window.confirm(`Unlink agent ${code.trim().toUpperCase()} from its login?`)) return;
    setBusy("unlink");
    const result = await adminUnlinkAgent(code);
    setBusy(null);
    if (result.ok) toast.success(`Agent ${code.trim().toUpperCase()} is no longer linked to a login.`);
    else toast.error(result.message ?? "Unlinking failed.");
  };

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Link2 className="h-5 w-5 text-primary" /> Link agent to login
        </CardTitle>
        <CardDescription>
          Agents normally link themselves at sign-up (their email must match the master listing). Use this when
          an agent's listing has no email or a different one: the agent signs up with their own email (the form
          lets them continue after a mismatch warning), then you link their code to that email here.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-[1fr_1.5fr_auto_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="linkAgentCode">Agent code</Label>
          <Input id="linkAgentCode" value={code} onChange={(e) => setCode(e.target.value)} className="uppercase" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="linkAgentEmail">Login email</Label>
          <Input id="linkAgentEmail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <Button onClick={link} disabled={busy !== null} className="gap-2">
          {busy === "link" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} Link
        </Button>
        <Button variant="outline" onClick={unlink} disabled={busy !== null} className="gap-2">
          {busy === "unlink" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlink className="h-4 w-4" />} Unlink
        </Button>
      </CardContent>
    </Card>
  );
}
