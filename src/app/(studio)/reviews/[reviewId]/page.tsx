import { PrivateReview } from "../../assistant/records";

export const metadata = { title: "Private review · Meridian" };

export default async function ReviewPage({ params }: { params: Promise<{ reviewId: string }> }) {
  const { reviewId } = await params;
  return <PrivateReview key={reviewId} reviewId={reviewId} />;
}
