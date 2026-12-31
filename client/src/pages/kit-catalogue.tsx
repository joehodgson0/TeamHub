import { FormEvent, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatPenceAsGbp, poundsInputToPence } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";

type CatalogueItem = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  pricePence: number;
  fulfilmentMode: "stock" | "made_to_order";
  allowInitials: boolean;
  allowName: boolean;
  allowSquadNumber: boolean;
  status: string;
  variants: Array<{ id: string; sizeLabel: string; stockQuantity: number | null }>;
};

export default function KitCataloguePage() {
  const { user } = useAuth();
  const clubId = user?.activeClubId || user?.clubId || "";
  const [name, setName] = useState("Home shirt");
  const [description, setDescription] = useState("Match shirt");
  const [imageUrl, setImageUrl] = useState("");
  const [price, setPrice] = useState("24.50");
  const [fulfilmentMode, setFulfilmentMode] = useState<"stock" | "made_to_order">("made_to_order");
  const [sizes, setSizes] = useState("YS, YM, YL");
  const [allowInitials, setAllowInitials] = useState(true);
  const [allowName, setAllowName] = useState(true);
  const [allowSquadNumber, setAllowSquadNumber] = useState(true);
  const [error, setError] = useState("");

  const catalogueQuery = useQuery<{ items: CatalogueItem[] }>({
    queryKey: ["/api/kit/staff/catalogue", clubId],
    enabled: Boolean(clubId),
    queryFn: async () => {
      const response = await fetch(`/api/kit/staff/catalogue?clubId=${encodeURIComponent(clubId)}`, { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load the catalogue");
      return body;
    },
  });

  const createItem = useMutation({
    mutationFn: async () => {
      const pricePence = poundsInputToPence(price);
      if (!Number.isInteger(pricePence)) throw new Error("Enter a price in pounds and pence, such as 24.50");
      const variants = sizes.split(",").map((size) => size.trim()).filter(Boolean).map((sizeLabel) => ({
        sizeLabel,
        stockQuantity: fulfilmentMode === "stock" ? 10 : null,
      }));
      const response = await apiRequest("POST", "/api/kit/catalogue", {
        clubId,
        name,
        description,
        imageUrl: imageUrl || null,
        pricePence,
        fulfilmentMode,
        allowInitials,
        allowName,
        allowSquadNumber,
        variants,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save the item");
      return body;
    },
    onSuccess: async () => {
      setError("");
      await queryClient.invalidateQueries({ queryKey: ["/api/kit/staff/catalogue", clubId] });
    },
    onError: (err: Error) => setError(err.message),
  });

  const archiveItem = useMutation({
    mutationFn: async (itemId: string) => {
      const response = await apiRequest("POST", `/api/kit/catalogue/${itemId}/archive`, {});
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not archive the item");
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/kit/staff/catalogue", clubId] });
    },
  });

  const onImageFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImageUrl(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    createItem.mutate();
  };

  return (
    <div className="page-enter space-y-6 pb-8" data-testid="kit-catalogue-page">
      <div>
        <p className="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary">Club catalogue</p>
        <h1 className="text-3xl font-extrabold">Kit catalogue</h1>
        <p className="mt-1 text-muted-foreground">Add configurable kit and merchandise. Prices are stored in pence.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>Add an item</CardTitle></CardHeader>
        <CardContent>
          <form className="grid gap-4 md:grid-cols-2" onSubmit={submit}>
            <div className="space-y-1">
              <Label htmlFor="kit-item-name">Name</Label>
              <Input id="kit-item-name" data-testid="input-kit-item-name" value={name} onChange={(event) => setName(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="kit-item-price">Price (£)</Label>
              <Input id="kit-item-price" data-testid="input-kit-item-price" value={price} onChange={(event) => setPrice(event.target.value)} />
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label htmlFor="kit-item-description">Description</Label>
              <Textarea id="kit-item-description" data-testid="input-kit-item-description" value={description} onChange={(event) => setDescription(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="kit-item-image">Image URL</Label>
              <Input id="kit-item-image" data-testid="input-kit-item-image" value={imageUrl.startsWith("data:") ? "" : imageUrl} onChange={(event) => setImageUrl(event.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="kit-item-file">Or upload an image</Label>
              <Input id="kit-item-file" data-testid="input-kit-item-file" type="file" accept="image/*" onChange={(event) => onImageFile(event.target.files?.[0])} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="kit-item-mode">Stock or made to order</Label>
              <select id="kit-item-mode" data-testid="select-kit-item-mode" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={fulfilmentMode} onChange={(event) => setFulfilmentMode(event.target.value as "stock" | "made_to_order")}>
                <option value="made_to_order">Made to order</option>
                <option value="stock">Stock held</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="kit-item-sizes">Sizes, comma separated</Label>
              <Input id="kit-item-sizes" data-testid="input-kit-item-sizes" value={sizes} onChange={(event) => setSizes(event.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowInitials} onChange={(event) => setAllowInitials(event.target.checked)} data-testid="checkbox-kit-initials" /> Allow initials</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowName} onChange={(event) => setAllowName(event.target.checked)} data-testid="checkbox-kit-name" /> Allow name</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allowSquadNumber} onChange={(event) => setAllowSquadNumber(event.target.checked)} data-testid="checkbox-kit-squad" /> Allow squad number</label>
            <div className="md:col-span-2">
              <Button type="submit" disabled={createItem.isPending} data-testid="button-save-kit-item">Save item</Button>
            </div>
          </form>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </CardContent>
      </Card>

      <section className="grid gap-4 lg:grid-cols-2" data-testid="kit-catalogue-list">
        {(catalogueQuery.data?.items || []).map((item) => (
          <Card key={item.id}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-3">
                <span>{item.name}</span>
                <Badge>{item.status}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {item.imageUrl && <img src={item.imageUrl} alt="" className="h-32 w-full rounded-md object-cover" />}
              <p className="text-sm">{formatPenceAsGbp(item.pricePence)} · {item.fulfilmentMode.replace(/_/g, " ")}</p>
              <p className="text-sm text-muted-foreground">{item.variants.map((variant) => variant.sizeLabel).join(", ")}</p>
              {item.status === "active" && (
                <Button variant="outline" onClick={() => archiveItem.mutate(item.id)} data-testid={`button-archive-kit-${item.id}`}>Archive</Button>
              )}
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}
