import { Badge } from "./ui/badge";
const S = { ORDERED: ["Ordered", "neutral"], PARTIAL: ["Part received", "warning"], RECEIVED: ["Received", "success"], CANCELLED: ["Cancelled", "outline"] } as const;
export const POStatus = ({ status }: { status: keyof typeof S }) => <Badge variant={S[status][1]}>{S[status][0]}</Badge>;
