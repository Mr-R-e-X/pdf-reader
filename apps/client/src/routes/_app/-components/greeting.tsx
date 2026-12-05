import { dayPart } from "@/lib/format";

type GreetingProps = {
  name?: string | null;
};

export default function Greeting({ name }: GreetingProps) {
  const first = name?.trim().split(/\s+/)[0];
  return (
    <header>
      <p className="label mb-3">{dayPart()}</p>
      <h1 className="font-serif text-4xl leading-[1.1] font-light tracking-tight sm:text-5xl">
        Welcome back{first ? `, ${first}` : ""}.
      </h1>
    </header>
  );
}
