import type { Metadata } from "next";
import CallBridge from "../../../../components/call-bridge";

export const metadata: Metadata = { title: "Call bridge · VeriCare" };

// Hidden feed for the pitch site's call slide: the current phone call, live.
export default function CallBridgePage() {
  return <CallBridge />;
}
