import type { Metadata } from "next";
import Showcase from "../../../../components/vc/showcase";
import "../../../showcase.css";

export const metadata: Metadata = { title: "Live showcase" };

// The finale stage: Maya's phone, the nurse queue and the Board / Call monitor in one frame,
// with the demo bar docked below.
export default function Page() {
  return <Showcase />;
}
