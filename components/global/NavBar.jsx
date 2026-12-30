"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Search,
  Menu,
  Bell,
  User,
  LogOut,
  Settings,
  X,
  Upload,
  VideoIcon,
  Bookmark,
  ThumbsUp,
} from "lucide-react";
import authStore from "@/store/authStore";
import useUIStore from "@/store/sidebarStore";
import { useSearchVideos } from "@/hooks/useQueries";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuGroup,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogPortal } from "@/components/ui/dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import BrandLogo from "@/components/global/BrandLogo";

function SearchResults({ query, videos, isLoading, onSelect }) {
  if (!query.trim()) return null;

  return (
    <Card className="search-results max-h-[min(20rem,calc(100dvh-8rem))] overflow-y-auto overflow-x-hidden p-4 shadow-lg">
      {isLoading ? (
        <div>
          <Skeleton className="h-6 w-3/4 mb-3" />
          <Skeleton className="h-6 w-1/2 mb-3" />
          <Skeleton className="h-6 w-2/3 mb-3" />
        </div>
      ) : videos?.length ? (
        <>
          <h2 className="mb-2 text-xl font-bold text-customRed md:text-2xl">
            Search Results
          </h2>
          <ul className="space-y-1">
            {videos.map((video) => (
              <li key={video.id} className="flex items-center">
                <Search className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
                <Link
                  prefetch={false}
                  href={`/search/${encodeURIComponent(video.snippet.title || query)}`}
                  className="min-w-0 flex-1 break-words rounded p-2 text-sm text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-customRed"
                  onClick={onSelect}
                >
                  {video.snippet.title}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="break-words py-4 text-center text-sm text-muted-foreground">
          No results found for &quot;{query}&quot;.
        </p>
      )}
    </Card>
  );
}

const NavBar = () => {
  const { user, logout } = authStore();

  const { isSidebarOpen, toggleSidebar } = useUIStore();
  const [query, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const { data: searchVideos, isLoading } = useSearchVideos(debouncedQuery);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 1000);

    return () => clearTimeout(timer);
  }, [query]);

  // Handle search input changes
  const handleSearchChange = (e) => {
    setSearchQuery(e.target.value);
  };

  const closeSearch = () => {
    setIsSearchOpen(false);
    setSearchQuery("");
  };

  const handleSearchSubmit = () => {
    if (!query.trim()) return;
    router.push(`/search/${encodeURIComponent(query.trim())}`);
    closeSearch();
  };

  const handleKeyDown = (event) => {
    if (event.key === "Escape") closeSearch();
    if (event.key === "Enter") {
      event.preventDefault();
      handleSearchSubmit();
    }
  };

  const handleLogout = async () => {
    await logout();
    toast.success("Signed out.");
    router.push("/");
  };

  const results = (
    <SearchResults
      query={query}
      videos={searchVideos}
      isLoading={isLoading || query !== debouncedQuery}
      onSelect={closeSearch}
    />
  );

  return (
    <nav className="app-top-nav relative z-50 flex h-14 shrink-0 items-center justify-between border-b border-border/70 bg-card/90 px-4 text-foreground shadow-sm shadow-black/[0.03] backdrop-blur-xl dark:bg-background dark:text-foreground sm:px-6 md:h-16">
      <div className="flex items-center gap-2 sm:gap-4">
        <Button
          variant="ghost"
          size="icon"
          className="app-sidebar-toggle md:hidden"
          onClick={toggleSidebar}
        >
          {isSidebarOpen ? (
            <X className="h-5 w-5" />
          ) : (
            <Menu className="h-5 w-5" />
          )}
        </Button>
        <BrandLogo size="sm" />
      </div>

      {/* Desktop Search */}
      <div className="hidden sm:block flex-1 max-w-xl mx-4">
        <div className="relative">
          <Input
            type="text"
            aria-label="Search"
            placeholder="Search"
            value={query}
            onChange={handleSearchChange}
            onKeyDown={handleKeyDown}
            className="w-full rounded-full border-border/80 bg-muted/80 px-4 py-2 text-foreground shadow-inner shadow-black/[0.02] placeholder:text-muted-foreground focus:ring-2 focus:ring-customRed dark:bg-secondary"
          />
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-2 top-1/2 transform -translate-y-1/2"
            onClick={handleSearchSubmit}
            disabled={!query}
            aria-label="Search"
          >
            <Search className="h-4 w-4 text-muted-foreground" />
          </Button>
          {query && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-8 top-1/2 transform -translate-y-1/2"
              aria-label="Clear search"
              onClick={closeSearch}
            >
              <X className="h-4 w-4 text-muted-foreground" />
            </Button>
          )}
          {!isSearchOpen && query.trim() && (
            <div className="absolute inset-x-0 top-full mt-2">{results}</div>
          )}
        </div>
      </div>

      {/* Mobile Search */}
      <div className="flex items-center gap-2 sm:gap-4">
        <Dialog
          open={isSearchOpen}
          onOpenChange={(open) => {
            if (open) setIsSearchOpen(true);
            else closeSearch();
          }}
        >
          <DialogPrimitive.Trigger asChild>
            <Button variant="ghost" size="icon" className="sm:hidden" aria-label="Open search">
              <Search className="h-5 w-5" />
            </Button>
          </DialogPrimitive.Trigger>
          <DialogPortal>
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className={cn(
                "fixed inset-x-0 top-14 z-[60] bg-background shadow-lg sm:hidden",
                "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
                "data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-top-[48%]",
              )}
            >
              <DialogPrimitive.Title className="sr-only">Search videos</DialogPrimitive.Title>
              <div className="flex items-center gap-2 p-4">
                <Input
                  type="text"
                  aria-label="Search"
                  placeholder="Search"
                  value={query}
                  onChange={handleSearchChange}
                  onKeyDown={handleKeyDown}
                  className="min-w-0 flex-1"
                  autoFocus
                />
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleSearchSubmit}
                  disabled={!query}
                  aria-label="Search"
                >
                  <Search className="h-5 w-5" />
                </Button>
                <DialogPrimitive.Close asChild>
                  <Button variant="ghost" size="icon" aria-label="Close search">
                    <X className="h-5 w-5" />
                  </Button>
                </DialogPrimitive.Close>
              </div>
              {results}
            </DialogPrimitive.Content>
          </DialogPortal>
        </Dialog>

        {user && (
          <>
            {/* Desktop upload Button */}
            <Link prefetch={false} href="/studio/upload">
              <Button
                variant="ghost"
                size="icon"
                className="hidden sm:inline-flex"
                aria-label="Upload video"
              >
                <Upload className="h-5 w-5" />
              </Button>
            </Link>

            {/* Notification Bell */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="inline-flex relative"
                >
                  <Bell className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel>Library</DropdownMenuLabel>
                <DropdownMenuItem asChild>
                  <Link
                    prefetch={false} href="/saved-videos"
                    className="flex items-center gap-2"
                  >
                    <Bookmark className="h-4 w-4" />
                    <span>Saved videos</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link
                    prefetch={false} href="/liked-videos"
                    className="flex items-center gap-2"
                  >
                    <ThumbsUp className="h-4 w-4" />
                    <span>Liked videos</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link prefetch={false} href="/history" className="flex items-center gap-2">
                    <VideoIcon className="h-4 w-4" />
                    <span>Watch history</span>
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}

        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="relative h-8 w-8 rounded-full">
                <Avatar>
                  <AvatarImage
                    src={user.photoURL || undefined}
                    alt={user.email || "User"}
                  />
                  <AvatarFallback>
                    {user.displayName
                      ?.split(" ")
                      .map((n) => n[0])
                      .join("")
                      .toUpperCase() || "U"}
                  </AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" forceMount>
              <div className="flex items-center justify-start gap-2 p-2">
                <Avatar className="h-8 w-8">
                  <AvatarImage
                    src={user.photoURL || undefined}
                    alt={user.email || "User"}
                  />
                  <AvatarFallback>
                    {user.displayName
                      ?.split(" ")
                      .map((n) => n[0])
                      .join("")
                      .toUpperCase() || "U"}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col space-y-1 leading-none">
                  {user.email && (
                    <p className="font-medium text-sm truncate">{user.email}</p>
                  )}
                </div>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem asChild>
                  <Link prefetch={false} href="/your-videos" className="flex items-center">
                    <VideoIcon className="mr-2 h-4 w-4" />
                    <span>Your videos</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link prefetch={false} href="/saved-videos" className="flex items-center">
                    <Bookmark className="mr-2 h-4 w-4" />
                    <span>Saved videos</span>
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuGroup>
              {/* Mobile Upload Link in User Dropdown */}
              <DropdownMenuItem asChild className="sm:hidden">
                <Link prefetch={false} href="/studio/upload" className="flex items-center">
                  <Upload className="mr-2 h-4 w-4" />
                  <span>Upload video</span>
                </Link>
              </DropdownMenuItem>

              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link prefetch={false} href="/settings">
                  <Settings className="mr-2 h-4 w-4" />
                  <span>Settings</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleLogout}>
                <LogOut className="mr-2 h-4 w-4" />
                <span>Log out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Link prefetch={false} href="/auth">
            <Button
              variant="default"
              className="bg-customRed hover:bg-customRed/90 h-8 px-3 sm:px-4"
              size="sm"
            >
              <User className="h-4 w-4 sm:mr-2" />
              <span className="hidden sm:inline">Sign In</span>
            </Button>
          </Link>
        )}
      </div>
    </nav>
  );
};

export default NavBar;
