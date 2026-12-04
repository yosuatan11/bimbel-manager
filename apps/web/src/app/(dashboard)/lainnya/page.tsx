import { requireUser } from "@/server/auth";
import { PageTitle, Card } from "@/components/ui";
import { Nav } from "@/components/nav";
import { PasswordForm } from "@/components/login-form";
export default async function More() {
  const user = await requireUser();
  return (
    <>
      <PageTitle
        title="Menu & akun"
        description="Akses fitur lainnya dan kelola kata sandi akun."
      />
      <div className="grid-two">
        <Card title="Navigasi">
          <Nav owner={user.role === "OWNER"} />
        </Card>
        <Card title="Ubah kata sandi">
          <PasswordForm />
        </Card>
      </div>
    </>
  );
}
