import { HolidayPageLoader } from "@/app/components/campaign/HolidayMoments";
import { Skeleton, SkeletonGrid } from "@/app/components/ui/Skeleton";

export default function DashboardLoading() {
  return (
    <HolidayPageLoader>
    <div className="p-6 space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <SkeletonGrid count={8} />
    </div>
    </HolidayPageLoader>
  );
}
