import { notFound } from "next/navigation";
import Diagnostics from "./diagnostics";

export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Diagnostics />;
}
