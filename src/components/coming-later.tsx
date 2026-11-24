export function ComingLater({ title, step }: { title: string; step: string }) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-2">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">Comes in {step} of the build order. The mockups show how it will look.</p>
    </div>
  );
}
