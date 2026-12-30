import ComponentView from '@/components/ComponentView';

// One static page for every /view/<LCSC id>; the Worker serves it for all of
// them and the component reads the id from the address.
export default function Page() {
  return <ComponentView />;
}
