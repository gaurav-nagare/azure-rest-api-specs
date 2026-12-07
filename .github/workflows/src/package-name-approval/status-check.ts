import type { Core, GitHub, GitHubScriptArgs } from "@azure-tools/github-core/github";
import { extractInputs } from "@azure-tools/github-core/context";
import { PER_PAGE_MAX } from "../../../shared/src/github.ts";

type PackageNameStatus = {
  state: "success" | "pending";
  description: string;
};

/**
 * Verify package name approval status and report as a commit status on the PR.
 */
export default async function statusCheck({ github, context, core }: GitHubScriptArgs) {
  const { owner, repo, issue_number } = await extractInputs(github, context, core);
  const { data: pr } = await github.rest.pulls.get({
    owner,
    repo,
    pull_number: issue_number,
  });

  await setPackageNameStatus({
    github,
    core,
    owner,
    repo,
    headSha: pr.head.sha,
    labels: pr.labels.map((label: { name?: string }) => label.name ?? ""),
  });
}

/**
 * Report the "Package Name Approval" commit status derived from the PR's package-name labels.
 */
export async function setPackageNameStatus({
  github,
  core,
  owner,
  repo,
  headSha,
  labels,
}: {
  github: GitHub;
  core: Core;
  owner: string;
  repo: string;
  headSha: string;
  labels: string[];
}) {
  let status: PackageNameStatus;
  if (!labels.includes("package-name-review-required")) {
    core.info("No package name review required, passing");
    status = { state: "success", description: "No package name review required" };
  } else {
    const pendingLabels = labels.filter(
      (label) => label.startsWith("package-name-") && label.endsWith("-pending"),
    );
    if (pendingLabels.length > 0) {
      const pending = pendingLabels
        .map((l) => l.replace("package-name-", "").replace("-pending", ""))
        .join(", ");
      status = { state: "pending", description: `Pending: ${pending}` };
      core.info(`Package name approval pending for: ${pending}`);
    } else if (labels.includes("package-name-approved")) {
      core.info("All package names approved - merge allowed");
      status = { state: "success", description: "All package names approved" };
    } else {
      core.warning("package-name-review-required is set but no pending or approved labels found");
      status = { state: "pending", description: "Package name review in progress" };
    }
  }

  const { data: statuses } = await github.rest.repos.listCommitStatusesForRef({
    owner,
    repo,
    ref: headSha,
    per_page: PER_PAGE_MAX,
  });
  const currentStatus = statuses.find((item) => item.context === "Package Name Approval");
  if (currentStatus?.state === status.state && currentStatus.description === status.description) {
    core.info(`Package Name Approval status is already ${status.state}: ${status.description}`);
    return;
  }

  await github.rest.repos.createCommitStatus({
    owner,
    repo,
    sha: headSha,
    ...status,
    context: "Package Name Approval",
  });
}
