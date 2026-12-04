/** El editor de Scratch necesita una pantalla grande: en un celular tapa el editor y lo dice. */
export function SoloCompu() {
  return (
    <div className="absolute inset-0 z-20 grid place-items-center bg-card p-6 text-center md:hidden">
      <p className="text-lg font-semibold text-balance">Scratch no entra en el celular. Entrá desde una compu.</p>
    </div>
  );
}
